import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cargar, require } from './soporte/jsx.mjs'
import * as registro from '../lib/experiments.js'

const { createElement } = require('react')
const { renderToStaticMarkup } = require('react-dom/server')

const imagenes = registro.getExperiment('designers').images

async function pintar(images) {
  const ExperimentDetail = await cargar('components/ExperimentDetail.jsx', {
    '@/components/CommentDialog': () => null,
    '@/components/ImageCarousel': await cargar('components/ImageCarousel.jsx'),
    '@/lib/experiments': registro,
    '@/lib/experiment-components': { EXPERIMENT_COMPONENTS: {} },
  })
  const experiment = { ...registro.getExperiment('designers'), images }
  return renderToStaticMarkup(createElement(ExperimentDetail, { experiment }))
}

test('con dos imágenes o más, el diseño sale en un carrusel con todas dentro', async () => {
  const html = await pintar(imagenes)
  assert.equal(html.match(/data-slot="carousel"/g)?.length, 1)
  assert.equal(html.match(/data-slot="carousel-item"/g)?.length, imagenes.length)
  for (const { src, caption } of imagenes) {
    assert.ok(html.includes(`src="${src}"`), src)
    assert.ok(html.includes(caption), caption)
  }
  assert.match(html, /aria-label="Imagen anterior"/)
  assert.match(html, /aria-label="Imagen siguiente"/)
})

test('con una sola imagen no hay carrusel', async () => {
  const html = await pintar(imagenes.slice(0, 1))
  assert.ok(html.includes(`src="${imagenes[0].src}"`))
  assert.ok(!html.includes('data-slot="carousel"'))
})
