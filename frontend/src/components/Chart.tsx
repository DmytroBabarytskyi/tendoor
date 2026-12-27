import { BarChart, ScatterChart } from 'echarts/charts'
import { GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent } from 'echarts/components'
import * as echarts from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { useEffect, useRef } from 'react'

// лише потрібні модулі ECharts — менший бандл, ніж повний пакет
echarts.use([BarChart, ScatterChart, GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent, CanvasRenderer])

export type ChartOption = echarts.EChartsCoreOption

type Props = {
  option: ChartOption
  height?: number
  /** опис для тих, хто не бачить графіка */
  label?: string
  /** натиснуто точку: отримує її запис у даних ряду */
  onPick?: (data: unknown) => void
}

export default function Chart({ option, height = 360, label, onPick }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const chart = useRef<echarts.ECharts | null>(null)

  useEffect(() => {
    if (!ref.current) return
    chart.current = echarts.init(ref.current)
    const observer = new ResizeObserver(() => chart.current?.resize())
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      chart.current?.dispose()
    }
  }, [])

  useEffect(() => {
    chart.current?.setOption(option, true)
  }, [option])

  useEffect(() => {
    const c = chart.current
    if (!c || !onPick) return
    const pick = (e: { data?: unknown }) => onPick(e.data)
    c.on('click', pick)
    return () => {
      if (!c.isDisposed()) c.off('click', pick)
    }
  }, [onPick])

  return <div ref={ref} role={label ? 'img' : undefined} aria-label={label} style={{ width: '100%', height }} />
}
