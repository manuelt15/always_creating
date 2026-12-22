import { notFound } from 'next/navigation'
import { DrawerDescription, DrawerTitle } from '@ui-sdk/react/drawer'
import ExperimentDetail from '@/components/ExperimentDetail'
import ExperimentPanel from '@/components/ExperimentPanel'
import { EXPERIMENTS, getExperiment } from '@/lib/experiments'

export function generateStaticParams() {
  return EXPERIMENTS.map(({ slug }) => ({ slug }))
}

export default async function PanelExperimentPage({ params }) {
  const { slug } = await params
  const experiment = getExperiment(slug)
  if (!experiment) notFound()

  return (
    <ExperimentPanel key={slug} slug={slug} number={experiment.number}>
      <ExperimentDetail experiment={experiment} Titulo={DrawerTitle} Resumen={DrawerDescription} />
    </ExperimentPanel>
  )
}
