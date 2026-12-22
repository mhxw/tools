import {
  createPublicClient,
  fallback,
  formatUnits,
  getAddress,
  http,
  parseAbi,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from 'viem'
import { getChain, rpcUrls } from '../chains'
import {
  INFINITY_CL_POOL_MANAGER_ADDRESS,
  WBNB_ADDRESS,
  infinityPoolId,
  type InfinityPoolKey,
} from './pancake-swap'

/** PancakeSwap Infinity CLPositionManager on BNB Chain (also Base). */
export const INFINITY_CL_POSITION_MANAGER_ADDRESS: Address =
  '0x55f4c8abA71A1e923edC303eb4fEfF14608cC226'

const BSC_CHAIN_ID = 56
const LLAMA_PRICES_URL = 'https://coins.llama.fi/prices/current/'
const PRICE_TIMEOUT_MS = 8_000

const Q96 = 1n << 96n
const Q128 = 1n << 128n
const MOD = 1n << 256n
const UINT256_LIMIT = 1n << 256n
const MIN_TICK = -887272
const MAX_TICK = 887272

const CL_POSITION_MANAGER_ABI = parseAbi([
  'function positions(uint256 tokenId) view returns ((address currency0, address currency1, address hooks, address poolManager, uint24 fee, bytes32 parameters) poolKey, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)',
  'function ownerOf(uint256 tokenId) view returns (address)',
])

const CL_POOL_MANAGER_ABI = parseAbi([
  'function getSlot0(bytes32 id) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)',
  'function getFeeGrowthGlobals(bytes32 id) view returns (uint256 feeGrowthGlobal0X128, uint256 feeGrowthGlobal1X128)',
  'function getPoolTickInfo(bytes32 id, int24 tick) view returns (uint128 liquidityGross, int128 liquidityNet, uint256 feeGrowthOutside0X128, uint256 feeGrowthOutside1X128)',
])

const TOKEN_METADATA_ABI = parseAbi([
  'function symbol() view returns (string)',
  'function name() view returns (string)',
  'function decimals() view returns (uint8)',
])

export type PositionErrorCode = 'invalid' | 'not-found' | 'network'

export class PositionError extends Error {
  code: PositionErrorCode

  constructor(code: PositionErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'PositionError'
    this.code = code
  }
}

export type PositionToken = {
  address: Address
  symbol: string
  name: string
  decimals: number
  native: boolean
  pooled: bigint
  fees: bigint
  priceUsd?: number
}

export type PriceRange = {
  min: number
  max: number
}

export type InfinityPosition = {
  tokenId: bigint
  owner?: Address
  poolId: Hex
  token0: PositionToken
  token1: PositionToken
  tickLower: number
  tickUpper: number
  currentTick: number
  sqrtPriceX96: bigint
  liquidity: bigint
  inRange: boolean
  rangeState: 'in' | 'below' | 'above'
  lpFee: number
  /** Human-readable spot price: token1 per 1 token0. */
  token1PerToken0: number
  /** Human-readable spot price: token0 per 1 token1. */
  token0PerToken1: number
  /** Human-readable price range: token1 per 1 token0 across the tick range. */
  token1PerToken0Range: PriceRange
  /** Human-readable price range: token0 per 1 token1 across the tick range. */
  token0PerToken1Range: PriceRange
}

type TokenMetadata = {
  address: Address
  symbol: string
  name: string
  decimals: number
  native: boolean
}

function shortAddress(address: Address) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

function bscPublicClient(): PublicClient {
  return createPublicClient({
    chain: getChain(BSC_CHAIN_ID),
    transport: fallback(
      rpcUrls(BSC_CHAIN_ID).map((url) =>
        http(url, { timeout: 10_000, retryCount: 0 }),
      ),
    ),
  })
}

/** Accepts a numeric position ID, `#123`, or a PancakeSwap Infinity CL link. */
export function parsePositionId(value: string): bigint | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined

  const urlMatch = trimmed.match(/\/infinityCl\/(\d+)(?:[/?#]|$)/i)
  const raw = (urlMatch?.[1] ?? trimmed.replace(/^#/, '')).trim()
  if (!/^\d+$/.test(raw)) return undefined

  const id = BigInt(raw)
  if (id <= 0n || id >= UINT256_LIMIT) return undefined
  return id
}

/* Uniswap v3 / Infinity concentrated-liquidity TickMath. */
const TICK_FACTORS: ReadonlyArray<readonly [number, bigint]> = [
  [0x1, 0xfffcb933bd6fad37aa2d162d1a594001n],
  [0x2, 0xfff97272373d413259a46990580e213an],
  [0x4, 0xfff2e50f5f656932ef12357cf3c7fdccn],
  [0x8, 0xffe5caca7e10e4e61c3624eaa0941cd0n],
  [0x10, 0xffcb9843d60f6159c9db58835c926644n],
  [0x20, 0xff973b41fa98c081472e6896dfb254c0n],
  [0x40, 0xff2ea16466c96a3843ec78b326b52861n],
  [0x80, 0xfe5dee046a99a2a811c461f1969c3053n],
  [0x100, 0xfcbe86c7900a88aedcffc83b479aa3a4n],
  [0x200, 0xf987a7253ac413176f2b074cf7815e54n],
  [0x400, 0xf3392b0822b70005940c7a398e4b70f3n],
  [0x800, 0xe7159475a2c29b7443b29c7fa6e889d9n],
  [0x1000, 0xd097f3bdfd2022b8845ad8f792aa5825n],
  [0x2000, 0xa9f746462d870fdf8a65dc1f90e061e5n],
  [0x4000, 0x70d869a156d2a1b890bb3df62baf32f7n],
  [0x8000, 0x31be135f97d08fd981231505542fcfa6n],
  [0x10000, 0x9aa508b5b7a84e1c677de54f3e99bc9n],
  [0x20000, 0x5d6af8dedb81196699c329225ee604n],
  [0x40000, 0x2216e584f5fa1ea926041bedfe98n],
  [0x80000, 0x48a170391f7dc42444e8fa2n],
]

export function getSqrtRatioAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) {
    throw new RangeError('Tick out of range')
  }

  const absTick = Math.abs(tick)
  let ratio =
    absTick & 0x1
      ? TICK_FACTORS[0][1]
      : 0x100000000000000000000000000000000n

  for (let index = 1; index < TICK_FACTORS.length; index += 1) {
    const [bit, factor] = TICK_FACTORS[index]
    if (absTick & bit) {
      ratio = (ratio * factor) >> 128n
    }
  }

  if (tick > 0) {
    ratio = (UINT256_LIMIT - 1n) / ratio
  }

  const roundUp = ratio % (1n << 32n) === 0n ? 0n : 1n
  return (ratio >> 32n) + roundUp
}

function amountsForPosition(
  liquidity: bigint,
  sqrtPriceX96: bigint,
  tickLower: number,
  tickUpper: number,
) {
  if (liquidity === 0n) return { amount0: 0n, amount1: 0n }

  const sqrtLower = getSqrtRatioAtTick(tickLower)
  const sqrtUpper = getSqrtRatioAtTick(tickUpper)

  if (sqrtPriceX96 <= sqrtLower) {
    return {
      amount0:
        (liquidity * Q96 * (sqrtUpper - sqrtLower)) /
        (sqrtUpper * sqrtLower),
      amount1: 0n,
    }
  }

  if (sqrtPriceX96 >= sqrtUpper) {
    return {
      amount0: 0n,
      amount1: (liquidity * (sqrtUpper - sqrtLower)) / Q96,
    }
  }

  return {
    amount0:
      (liquidity * Q96 * (sqrtUpper - sqrtPriceX96)) /
      (sqrtUpper * sqrtPriceX96),
    amount1: (liquidity * (sqrtPriceX96 - sqrtLower)) / Q96,
  }
}

function pricesAtTick(
  tick: number,
  token0Decimals: number,
  token1Decimals: number,
) {
  const sqrtRatio = Number(getSqrtRatioAtTick(tick)) / 2 ** 96
  const rawPrice = sqrtRatio * sqrtRatio
  const token1PerToken0 =
    rawPrice * 10 ** (token0Decimals - token1Decimals)
  const token0PerToken1 =
    token1PerToken0 > 0 ? 1 / token1PerToken0 : Number.NaN
  return { token1PerToken0, token0PerToken1 }
}

function toPriceRange(a: number, b: number): PriceRange {
  return { min: Math.min(a, b), max: Math.max(a, b) }
}

function feeGrowthInside(
  global: bigint,
  lowerOutside: bigint,
  upperOutside: bigint,
  tickLower: number,
  tickUpper: number,
  currentTick: number,
) {
  const below =
    currentTick >= tickLower
      ? lowerOutside
      : (global - lowerOutside + MOD) % MOD
  const above =
    currentTick < tickUpper
      ? upperOutside
      : (global - upperOutside + MOD) % MOD
  return (global - below - above + MOD * 2n) % MOD
}

type MulticallCallResult<T> =
  | { status: 'success'; result: T }
  | { status: 'failure'; error: Error }

type Slot0Data = readonly [bigint, number, number, number]
type FeeGrowthData = readonly [bigint, bigint]
type TickInfoData = readonly [bigint, bigint, bigint, bigint]

function parseTokenMetadata(
  results: ReadonlyArray<MulticallCallResult<unknown>>,
  start: number,
  address: Address,
): TokenMetadata {
  if (address === zeroAddress) {
    return {
      address,
      symbol: 'BNB',
      name: 'BNB',
      decimals: 18,
      native: true,
    }
  }

  const symbolResult = results[start]
  const nameResult = results[start + 1]
  const decimalsResult = results[start + 2]
  const rawSymbol =
    symbolResult?.status === 'success' ? symbolResult.result : undefined
  const rawName =
    nameResult?.status === 'success' ? nameResult.result : undefined
  const rawDecimals =
    decimalsResult?.status === 'success' ? decimalsResult.result : undefined

  const decimals =
    rawDecimals !== undefined && Number.isInteger(Number(rawDecimals))
      ? Number(rawDecimals)
      : 18
  const symbol =
    typeof rawSymbol === 'string' && rawSymbol.trim()
      ? rawSymbol.trim()
      : shortAddress(address)
  const name =
    typeof rawName === 'string' && rawName.trim()
      ? rawName.trim()
      : symbol

  return { address, symbol, name, decimals, native: false }
}

type LlamaResponse = {
  coins?: Record<string, { price?: number } | undefined>
}

/** Price tokens in USD with DeFiLlama, which the PancakeSwap UI also uses. */
async function fetchUsdPrices(
  addresses: Address[],
  signal?: AbortSignal,
): Promise<Map<string, number>> {
  const priceIds = new Map<string, string>()
  for (const address of addresses) {
    const priceAddress =
      address === zeroAddress ? WBNB_ADDRESS : address
    priceIds.set(
      address.toLowerCase(),
      `bsc:${priceAddress.toLowerCase()}`,
    )
  }

  const ids = [...new Set(priceIds.values())]
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), PRICE_TIMEOUT_MS)
  const forwardAbort = () => controller.abort()
  signal?.addEventListener('abort', forwardAbort)

  try {
    const response = await fetch(
      `${LLAMA_PRICES_URL}${ids.join(',')}`,
      {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      },
    )
    if (!response.ok) return new Map()

    const payload = (await response.json()) as LlamaResponse
    const coins = payload.coins ?? {}
    const prices = new Map<string, number>()

    for (const [address, id] of priceIds) {
      const price = Number(coins[id]?.price)
      if (Number.isFinite(price) && price > 0) {
        prices.set(address, price)
      }
    }
    return prices
  } catch {
    return new Map()
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', forwardAbort)
  }
}

export async function fetchInfinityPosition(
  input: string,
  signal?: AbortSignal,
): Promise<InfinityPosition> {
  const tokenId = parsePositionId(input)
  if (!tokenId) throw new PositionError('invalid')

  const client = bscPublicClient()

  let positionResult
  let ownerResult
  try {
    const results = await client.multicall({
      allowFailure: true,
      contracts: [
        {
          address: INFINITY_CL_POSITION_MANAGER_ADDRESS,
          abi: CL_POSITION_MANAGER_ABI,
          functionName: 'positions',
          args: [tokenId],
        },
        {
          address: INFINITY_CL_POSITION_MANAGER_ADDRESS,
          abi: CL_POSITION_MANAGER_ABI,
          functionName: 'ownerOf',
          args: [tokenId],
        },
      ],
    })
    positionResult = results[0]
    ownerResult = results[1]
  } catch {
    throw new PositionError('network')
  }

  if (positionResult.status !== 'success') {
    throw new PositionError('not-found')
  }

  const position = positionResult.result
  const rawPoolKey = position[0]
  const currency0 = getAddress(rawPoolKey.currency0)
  const currency1 = getAddress(rawPoolKey.currency1)

  if (
    currency0 === zeroAddress &&
    currency1 === zeroAddress
  ) {
    throw new PositionError('not-found')
  }
  if (currency0.toLowerCase() === currency1.toLowerCase()) {
    throw new PositionError('not-found')
  }

  const poolKey: InfinityPoolKey = {
    currency0,
    currency1,
    hooks: getAddress(rawPoolKey.hooks),
    poolManager: getAddress(rawPoolKey.poolManager),
    fee: Number(rawPoolKey.fee),
    parameters: rawPoolKey.parameters,
  }

  if (poolKey.poolManager === zeroAddress) {
    throw new PositionError('not-found')
  }

  const poolId = infinityPoolId(poolKey)
  const tickLower = Number(position[1])
  const tickUpper = Number(position[2])
  const liquidity = position[3]
  const feeGrowthInside0Last = position[4]
  const feeGrowthInside1Last = position[5]

  if (
    tickLower < MIN_TICK ||
    tickUpper > MAX_TICK ||
    tickLower >= tickUpper
  ) {
    throw new PositionError('not-found')
  }

  const pricePromise = fetchUsdPrices([currency0, currency1], signal)
  const metadataStart0 = 4
  const metadataStart1 = 7

  // One Multicall3 aggregate3 batch for pool state, ticks and token metadata.
  // Metadata calls for the native currency (zero address) are still included
  // and simply fail harmlessly under allowFailure.
  let combinedResults
  try {
    combinedResults = await client.multicall({
      allowFailure: true,
      contracts: [
        {
          address: poolKey.poolManager,
          abi: CL_POOL_MANAGER_ABI,
          functionName: 'getSlot0',
          args: [poolId],
        },
        {
          address: poolKey.poolManager,
          abi: CL_POOL_MANAGER_ABI,
          functionName: 'getFeeGrowthGlobals',
          args: [poolId],
        },
        {
          address: poolKey.poolManager,
          abi: CL_POOL_MANAGER_ABI,
          functionName: 'getPoolTickInfo',
          args: [poolId, tickLower],
        },
        {
          address: poolKey.poolManager,
          abi: CL_POOL_MANAGER_ABI,
          functionName: 'getPoolTickInfo',
          args: [poolId, tickUpper],
        },
        {
          address: currency0,
          abi: TOKEN_METADATA_ABI,
          functionName: 'symbol',
        },
        {
          address: currency0,
          abi: TOKEN_METADATA_ABI,
          functionName: 'name',
        },
        {
          address: currency0,
          abi: TOKEN_METADATA_ABI,
          functionName: 'decimals',
        },
        {
          address: currency1,
          abi: TOKEN_METADATA_ABI,
          functionName: 'symbol',
        },
        {
          address: currency1,
          abi: TOKEN_METADATA_ABI,
          functionName: 'name',
        },
        {
          address: currency1,
          abi: TOKEN_METADATA_ABI,
          functionName: 'decimals',
        },
      ],
    })
  } catch {
    throw new PositionError('network')
  }

  const results =
    combinedResults as unknown as ReadonlyArray<
      MulticallCallResult<unknown>
    >
  const slot0Result = results[0] as MulticallCallResult<Slot0Data>
  const growthResult = results[1] as MulticallCallResult<FeeGrowthData>
  const lowerTickResult = results[2] as MulticallCallResult<TickInfoData>
  const upperTickResult = results[3] as MulticallCallResult<TickInfoData>

  if (
    slot0Result.status !== 'success' ||
    growthResult.status !== 'success' ||
    lowerTickResult.status !== 'success' ||
    upperTickResult.status !== 'success'
  ) {
    throw new PositionError('network')
  }

  const metadata0 = parseTokenMetadata(results, metadataStart0, currency0)
  const metadata1 = parseTokenMetadata(results, metadataStart1, currency1)
  const prices = await pricePromise

  const sqrtPriceX96 = slot0Result.result[0]
  const currentTick = Number(slot0Result.result[1])
  const lpFee = Number(slot0Result.result[3])
  const [feeGrowthGlobal0, feeGrowthGlobal1] = growthResult.result
  const feeGrowthOutsideLower0 = lowerTickResult.result[2]
  const feeGrowthOutsideLower1 = lowerTickResult.result[3]
  const feeGrowthOutsideUpper0 = upperTickResult.result[2]
  const feeGrowthOutsideUpper1 = upperTickResult.result[3]

  const { amount0, amount1 } = amountsForPosition(
    liquidity,
    sqrtPriceX96,
    tickLower,
    tickUpper,
  )

  const feeGrowthInside0 = feeGrowthInside(
    feeGrowthGlobal0,
    feeGrowthOutsideLower0,
    feeGrowthOutsideUpper0,
    tickLower,
    tickUpper,
    currentTick,
  )
  const feeGrowthInside1 = feeGrowthInside(
    feeGrowthGlobal1,
    feeGrowthOutsideLower1,
    feeGrowthOutsideUpper1,
    tickLower,
    tickUpper,
    currentTick,
  )
  const fees0 =
    (((feeGrowthInside0 - feeGrowthInside0Last + MOD) % MOD) * liquidity) /
    Q128
  const fees1 =
    (((feeGrowthInside1 - feeGrowthInside1Last + MOD) % MOD) * liquidity) /
    Q128

  const owner =
    ownerResult.status === 'success'
      ? getAddress(ownerResult.result)
      : undefined

  const sqrtPrice = Number(sqrtPriceX96) / 2 ** 96
  const rawPrice = sqrtPrice * sqrtPrice
  const token1PerToken0 =
    rawPrice * 10 ** (metadata0.decimals - metadata1.decimals)
  const token0PerToken1 =
    rawPrice > 0
      ? (1 / rawPrice) * 10 ** (metadata1.decimals - metadata0.decimals)
      : Number.NaN

  const lowerPrices = pricesAtTick(
    tickLower,
    metadata0.decimals,
    metadata1.decimals,
  )
  const upperPrices = pricesAtTick(
    tickUpper,
    metadata0.decimals,
    metadata1.decimals,
  )
  const token1PerToken0Range = toPriceRange(
    lowerPrices.token1PerToken0,
    upperPrices.token1PerToken0,
  )
  const token0PerToken1Range = toPriceRange(
    lowerPrices.token0PerToken1,
    upperPrices.token0PerToken1,
  )

  const makeToken = (
    metadata: TokenMetadata,
    pooled: bigint,
    fees: bigint,
  ): PositionToken => ({
    ...metadata,
    pooled,
    fees,
    priceUsd: prices.get(metadata.address.toLowerCase()),
  })

  const rangeState: InfinityPosition['rangeState'] =
    currentTick < tickLower
      ? 'below'
      : currentTick >= tickUpper
        ? 'above'
        : 'in'

  return {
    tokenId,
    owner,
    poolId,
    token0: makeToken(metadata0, amount0, fees0),
    token1: makeToken(metadata1, amount1, fees1),
    tickLower,
    tickUpper,
    currentTick,
    sqrtPriceX96,
    liquidity,
    inRange: rangeState === 'in',
    rangeState,
    lpFee,
    token1PerToken0,
    token0PerToken1,
    token1PerToken0Range,
    token0PerToken1Range,
  }
}

const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉']

function toSubscript(value: number) {
  return String(value)
    .split('')
    .map((digit) => SUBSCRIPT_DIGITS[Number(digit)] ?? digit)
    .join('')
}

/**
 * Compress decimals with 4+ leading zeros, e.g. 0.000000009958 → 0.0₈9958.
 * Smaller zero runs stay in plain decimal notation.
 */
function withCompactLeadingZeros(decimal: string) {
  if (!decimal.startsWith('0.')) return decimal
  const fraction = decimal.slice(2)
  const firstNonZero = fraction.search(/[1-9]/)
  if (firstNonZero < 4) return decimal
  const digits = fraction.slice(firstNonZero).replace(/0+$/, '')
  return `0.0${toSubscript(firstNonZero)}${digits}`
}

function formatExponential(value: number, fractionDigits: number) {
  const [rawMantissa, exponentText] = value
    .toExponential(fractionDigits)
    .split('e')
  const exponent = Number(exponentText)
  const mantissa = rawMantissa.replace(/0+$/, '').replace(/\.$/, '')
  if (exponent < 0) {
    const zeros = -exponent - 1
    if (zeros >= 4) {
      return `0.0${toSubscript(zeros)}${mantissa.replace('.', '')}`
    }
  }
  return `${mantissa}e${exponentText}`
}

/**
 * Show four significant digits, truncating instead of rounding so displayed
 * balances never overstate what the position actually holds.
 */
export function formatPositionAmount(
  amount: bigint,
  decimals: number,
  significantDigits = 4,
) {
  if (amount <= 0n) return '0'

  const raw = formatUnits(amount, decimals)
  const [rawInteger, rawFraction = ''] = raw.split('.')
  const integer = rawInteger.replace(/^0+(?=\d)/, '')

  if (integer !== '0') {
    const combined = `${integer}${rawFraction}`
    if (integer.length >= significantDigits) {
      return (
        combined.slice(0, significantDigits) +
        '0'.repeat(integer.length - significantDigits)
      )
    }
    const kept = combined.slice(0, significantDigits)
    const fraction = kept
      .slice(integer.length)
      .replace(/0+$/, '')
    return fraction ? `${integer}.${fraction}` : integer
  }

  const firstNonZero = rawFraction.search(/[1-9]/)
  if (firstNonZero === -1) return '0'

  const digits = rawFraction
    .slice(firstNonZero, firstNonZero + significantDigits)
    .replace(/0+$/, '')
  return withCompactLeadingZeros(
    `0.${'0'.repeat(firstNonZero)}${digits}`,
  )
}

export function formatUsdValue(
  amount: bigint,
  decimals: number,
  priceUsd?: number,
) {
  if (priceUsd === undefined || !Number.isFinite(priceUsd) || priceUsd <= 0) {
    return undefined
  }
  if (amount === 0n) return '$0'

  const value = Number(formatUnits(amount, decimals)) * priceUsd
  if (!Number.isFinite(value)) return undefined
  if (value === 0) return '$0'

  if (Math.abs(value) < 1e-6) {
    return `$${formatExponential(value, 3)}`
  }
  const text = value.toPrecision(12)
  if (!text.includes('e')) {
    const trimmed = text.includes('.')
      ? text.replace(/0+$/, '').replace(/\.$/, '')
      : text
    return `$${withCompactLeadingZeros(trimmed)}`
  }
  return `$${text}`
}

export { INFINITY_CL_POOL_MANAGER_ADDRESS }

/** Format a token spot price for the pair quote lines. */
export function formatTokenPrice(
  value: number,
  significantDigits = 10,
) {
  if (!Number.isFinite(value) || value <= 0) return '—'

  if (value >= 1e-6 && value < 1e21) {
    const text = value.toPrecision(significantDigits)
    if (!text.includes('e')) {
      const trimmed = text.includes('.')
        ? text.replace(/0+$/, '').replace(/\.$/, '')
        : text
      return withCompactLeadingZeros(trimmed)
    }
    return text
  }

  return formatExponential(value, 6)
}
