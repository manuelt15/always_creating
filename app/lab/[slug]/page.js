import Link from 'next/link'
import { notFound } from 'next/navigation'
import Navbar from '@/components/Navbar'
import Footer from '@/components/Footer'
import ExperimentDetail from '@/components/ExperimentDetail'
import { EXPERIMENTS, getExperiment } from '@/lib/experiments'

export function generateStaticParams() {
  return EXPERIMENTS.map(({ slug }) => ({ slug }))
}

// openGraph y twitter de una página sustituyen a los del layout: se heredan a mano
// (imagen, nombre del sitio, idioma y tarjeta grande) y se cambia solo lo propio.
export async function generateMetadata({ params }, parent) {
  const { slug } = await params
  const experiment = getExperiment(slug)
  if (!experiment) return {}
  const { openGraph, twitter } = await parent
  const title = `E/${experiment.number} ${experiment.title}`
  return {
    title,
    description: experiment.summary,
    alternates: { canonical: `/lab/${slug}` },
    openGraph: {
      siteName: openGraph?.siteName,
      locale: openGraph?.locale,
      images: openGraph?.images,
      type: 'article',
      url: `/lab/${slug}`,
      title,
      description: experiment.summary,
    },
    twitter: {
      card: twitter?.card,
      images: twitter?.images,
      title,
      description: experiment.summary,
    },
  }
}

export default async function ExperimentPage({ params }) {
  const { slug } = await params
  const experiment = getExperiment(slug)
  if (!experiment) notFound()

  return (
    <>
      <Navbar />

      <main id="main">
        <ExperimentDetail
          experiment={experiment}
          volver={
            <Link href="/#experimentos" className="label transition-colors duration-150 hover:text-paper">
              Volver a los experimentos
            </Link>
          }
        />
      </main>

      <Footer />
    </>
  )
}
