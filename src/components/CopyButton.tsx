'use client'

import { useEffect, useRef, useState } from 'react'
import { useI18n } from '@/i18n'

type Props = {
  value: string | (() => string)
  label?: string
  className?: string
  disabled?: boolean
}

export function CopyButton({ value, label, className, disabled }: Props) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  async function copy() {
    const text = typeof value === 'function' ? value() : value
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard permissions can be denied; keep the full value visible.
    }
  }

  return (
    <button
      className={className ?? 'btn btn-ghost btn-sm copy-btn'}
      type="button"
      onClick={copy}
      disabled={disabled}
    >
      {copied ? t('common.copied') : (label ?? t('common.copy'))}
    </button>
  )
}
