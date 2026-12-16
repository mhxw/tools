'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { explorerAddressUrl } from '../chain-meta'
import { useI18n } from '../i18n'
import {
  PositionError,
  fetchInfinityPosition,
  formatPositionAmount,
  formatTokenPrice,
  formatUsdValue,
  parsePositionId,
  type InfinityPosition as InfinityPositionData,
  type PositionErrorCode,
} from '../lib/infinity-position'
import { CopyButton } from './CopyButton'

type LookupState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; code: PositionErrorCode }
  | { status: 'ready'; position: InfinityPositionData }

const BSC_CHAIN_ID = 56

function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`
}

function formatUsdText(
  amount: bigint,
  decimals: number,
  priceUsd: number | undefined,
) {
  const usd = formatUsdValue(amount, decimals, priceUsd)
  return usd ? `(~${usd})` : undefined
}

export function InfinityPosition() {
  const { t } = useI18n()
  const [input, setInput] = useState('')
  const [state, setState] = useState<LookupState>({ status: 'idle' })
  const controllerRef = useRef<AbortController | null>(null)

  const runLookup = useCallback(async (raw: string) => {
    const value = raw.trim()
    if (!parsePositionId(value)) {
      setState({ status: 'error', code: 'invalid' })
      return
    }

    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setState({ status: 'loading' })

    try {
      const position = await fetchInfinityPosition(value, controller.signal)
      if (controller.signal.aborted) return

      setState({ status: 'ready', position })
      setInput(position.tokenId.toString())

      const url = new URL(window.location.href)
      url.searchParams.set('id', position.tokenId.toString())
      window.history.replaceState(null, '', url)
    } catch (error) {
      if (controller.signal.aborted) return
      setState({
        status: 'error',
        code: error instanceof PositionError ? error.code : 'network',
      })
    }
  }, [])

  useEffect(() => {
    const initial = new URLSearchParams(window.location.search).get('id')
    if (!initial) return
    // oxlint-disable-next-line react/set-state-in-effect -- read query params after hydration
    setInput(initial)
    void runLookup(initial)
  }, [runLookup])

  useEffect(
    () => () => {
      controllerRef.current?.abort()
    },
    [],
  )

  const position = state.status === 'ready' ? state.position : undefined
  const tokens = position ? [position.token0, position.token1] : []
  const rangeLabel = position
    ? position.rangeState === 'in'
      ? t('position.inRange')
      : position.rangeState === 'below'
        ? t('position.belowRange')
        : t('position.aboveRange')
    : ''
  const ownerUrl =
    position?.owner !== undefined
      ? explorerAddressUrl(BSC_CHAIN_ID, position.owner)
      : undefined

  return (
    <>
      <section className="panel position-panel">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{t('position.eyebrow')}</p>
            <h2>{t('position.title')}</h2>
          </div>
          <span className="network-chip">BNB Chain</span>
        </div>

        <p className="swap-lede">{t('position.lede')}</p>

        <form
          className="search-row position-search"
          onSubmit={(event) => {
            event.preventDefault()
            if (input.trim()) void runLookup(input)
          }}
        >
          <input
            className="text-input"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={t('position.placeholder')}
            spellCheck={false}
            autoComplete="off"
            aria-label={t('position.placeholder')}
            aria-invalid={state.status === 'error' && state.code === 'invalid'}
          />
          <button
            className="btn btn-primary"
            type="submit"
            disabled={state.status === 'loading' || !input.trim()}
          >
            {state.status === 'loading'
              ? t('position.lookingUp')
              : t('position.lookup')}
          </button>
        </form>
        <p className="tx-search-hint">{t('position.hint')}</p>

        {state.status === 'loading' && (
          <div className="status-box status-loading">
            <span className="spinner" /> {t('position.lookingUp')}
          </div>
        )}

        {state.status === 'error' && (
          <p className="notice notice-error">
            {state.code === 'invalid'
              ? t('position.invalid')
              : state.code === 'not-found'
                ? t('position.notFound')
                : t('position.networkError')}
          </p>
        )}

        {position && (
          <>
            <div className="position-summary">
              <div className="position-summary-main">
                <span className="position-id">
                  #{position.tokenId.toString()}
                </span>
                <CopyButton value={position.tokenId.toString()} />
                {position.owner && (
                  <span className="position-owner">
                    <span>{t('position.owner')}</span>{' '}
                    {ownerUrl ? (
                      <a
                        className="mono inline-link"
                        href={ownerUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortAddress(position.owner)}
                      </a>
                    ) : (
                      <span className="mono">
                        {shortAddress(position.owner)}
                      </span>
                    )}
                  </span>
                )}
              </div>
              <span
                className={`position-status ${
                  position.inRange ? 'is-in' : 'is-out'
                }`}
              >
                {rangeLabel}
              </span>
            </div>

            <div className="position-meta-grid">
              <div className="position-meta-item">
                <span>{t('position.ticks')}</span>
                <strong className="mono">
                  {position.tickLower} → {position.tickUpper}
                </strong>
              </div>
              <div className="position-meta-item">
                <span>{t('position.currentTick')}</span>
                <strong className="mono">{position.currentTick}</strong>
              </div>
              <div className="position-meta-item">
                <span>{t('position.pool')}</span>
                <div className="position-pool-row">
                  <strong className="mono" title={position.poolId}>
                    {shortAddress(position.poolId)}
                  </strong>
                  <CopyButton value={position.poolId} />
                </div>
              </div>
            </div>

            <div className="position-prices">
              <div className="position-price-group">
                <span className="position-prices-label">
                  {t('position.currentPrice')}
                </span>
                <div className="position-price-lines">
                  <strong className="mono">
                    1 {position.token0.symbol} ={' '}
                    {formatTokenPrice(position.token1PerToken0)}{' '}
                    {position.token1.symbol}
                  </strong>
                  <strong className="mono">
                    1 {position.token1.symbol} ={' '}
                    {formatTokenPrice(position.token0PerToken1)}{' '}
                    {position.token0.symbol}
                  </strong>
                </div>
              </div>

              <div className="position-price-group">
                <span className="position-prices-label">
                  {t('position.priceRange')} · {position.tickLower} →{' '}
                  {position.tickUpper}
                </span>
                <div className="position-price-lines">
                  <strong className="mono">
                    1 {position.token0.symbol} ={' '}
                    {formatTokenPrice(
                      position.token1PerToken0Range.min,
                      8,
                    )}{' '}
                    →{' '}
                    {formatTokenPrice(
                      position.token1PerToken0Range.max,
                      8,
                    )}{' '}
                    {position.token1.symbol}
                  </strong>
                  <strong className="mono">
                    1 {position.token1.symbol} ={' '}
                    {formatTokenPrice(
                      position.token0PerToken1Range.min,
                      8,
                    )}{' '}
                    →{' '}
                    {formatTokenPrice(
                      position.token0PerToken1Range.max,
                      8,
                    )}{' '}
                    {position.token0.symbol}
                  </strong>
                </div>
              </div>
            </div>

            <div className="position-table">
              <div className="position-head" aria-hidden="true">
                <span>{t('position.colToken')}</span>
                <span>{t('position.colPooled')}</span>
                <span>{t('position.colFees')}</span>
              </div>

              {tokens.map((token) => {
                const tokenUrl = explorerAddressUrl(
                  BSC_CHAIN_ID,
                  token.address,
                )
                const pooledUsd = formatUsdText(
                  token.pooled,
                  token.decimals,
                  token.priceUsd,
                )
                const feesUsd = formatUsdText(
                  token.fees,
                  token.decimals,
                  token.priceUsd,
                )

                return (
                  <div className="position-row" key={token.address}>
                    <div className="position-token">
                      <span className="position-symbol">{token.symbol}</span>
                      {tokenUrl ? (
                        <a
                          className="mono position-token-address"
                          href={tokenUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {shortAddress(token.address)}
                        </a>
                      ) : (
                        <span className="mono position-token-address">
                          {shortAddress(token.address)}
                        </span>
                      )}
                    </div>

                    <div className="position-amount">
                      <strong>
                        {formatPositionAmount(
                          token.pooled,
                          token.decimals,
                        )}
                      </strong>
                      {pooledUsd && (
                        <span className="position-usd">{pooledUsd}</span>
                      )}
                    </div>

                    <div className="position-amount">
                      <strong>
                        {formatPositionAmount(token.fees, token.decimals)}
                      </strong>
                      {feesUsd && (
                        <span className="position-usd">{feesUsd}</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            <p className="approvals-source">{t('position.sourceNote')}</p>
          </>
        )}
      </section>

      <section className="explainer approvals-explainer">
        <h2>{t('position.faqTitle')}</h2>
        <div className="explainer-grid">
          <article>
            <h3>{t('position.faq1Title')}</h3>
            <p>{t('position.faq1Body')}</p>
          </article>
          <article>
            <h3>{t('position.faq2Title')}</h3>
            <p>{t('position.faq2Body')}</p>
          </article>
          <article>
            <h3>{t('position.faq3Title')}</h3>
            <p>{t('position.faq3Body')}</p>
          </article>
        </div>
      </section>
    </>
  )
}
