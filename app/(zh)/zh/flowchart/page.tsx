import type { Metadata } from 'next'
import { FlowchartPage } from '@/components/pages/FlowchartPage'
import { pageMetadata } from '@/seo'

export const metadata: Metadata = pageMetadata('zh', 'flowchart')

export default function Page() {
  return <FlowchartPage />
}
