import type { Metadata } from 'next'
import { PositionPage } from '@/components/pages/PositionPage'
import { pageMetadata } from '@/seo'

export const metadata: Metadata = pageMetadata('en', 'position')

export default function Page() {
  return <PositionPage />
}
