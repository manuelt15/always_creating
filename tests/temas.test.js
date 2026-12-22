import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cargar, require } from './soporte/jsx.mjs';
import * as temas from '../lib/theme.js';
import { THEMES, DEFAULT_THEME, themeBootScript } from '../lib/theme.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'app/globals.css'), 'utf8');
const TOKENS = ['--ink', '--paper', '--accent', '--fill', '--on-fill', '--ash', '--line', '--line-strong', '--surface', '--surface-raised', '--dither'];

const bloque = (selector) => {
  const i = css.indexOf(selector);
  assert.ok(i > -1, `falta ${selector}`);
  return css.slice(i, css.indexOf('}', i));
};

test('el tema por defecto define todos los tokens en :root', () => {
  const raiz = bloque(':root {');
  for (const token of TOKENS) assert.match(raiz, new RegExp(`${token}:`), token);
});

test('cada tema alternativo redefine todos los tokens', () => {
  for (const { id } of THEMES.filter((t) => t.id !== DEFAULT_THEME)) {
    const tema = bloque(`:root[data-theme='${id}'] {`);
    for (const token of TOKENS) assert.match(tema, new RegExp(`${token}:`), `${id} ${token}`);
  }
});

test('el script de arranque solo acepta temas conocidos', () => {
  for (const { id } of THEMES.filter((t) => t.id !== DEFAULT_THEME)) {
    assert.match(themeBootScript, new RegExp(`"${id}"`));
  }
  assert.doesNotMatch(themeBootScript, new RegExp(`"${DEFAULT_THEME}"`));
});

test('no quedan colores fijos del tema azul fuera de los tokens', () => {
  const sinTokens = css.replace(/:root[^{]*\{[^}]*\}/g, '');
  assert.doesNotMatch(sinTokens, /rgba\(4, 10, 30|#1F4FEF|#A8C4FF/i);
});

test('el selector solo enseña cuadros de color, pero cada uno conserva su nombre accesible', async () => {
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const ThemeSwitcher = await cargar('components/ThemeSwitcher.jsx', { '@/lib/theme': temas });
  const html = renderToStaticMarkup(createElement(ThemeSwitcher));
  assert.equal(html.replace(/<[^>]*>/g, '').trim(), '');
  assert.match(html, /aria-label="Tema de color"/);
  for (const { label, swatch } of THEMES) {
    assert.ok(html.includes(`aria-label="${label}"`), label);
    assert.ok(html.includes(`background:${swatch}`), swatch);
  }
});

const luminancia = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a, b) => {
  const [alto, bajo] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (alto + 0.05) / (bajo + 0.05);
};

test('hay seis temas y todos se leen: 4,5:1 o más en texto y botones', () => {
  assert.deepEqual(THEMES.map((t) => t.id), ['azul', 'naranja', 'mono', 'fosforo', 'rosa', 'violeta']);
  for (const { id, swatch, ink } of THEMES) {
    const tema = bloque(id === DEFAULT_THEME ? ':root {' : `:root[data-theme='${id}'] {`);
    const valor = (token) => tema.match(new RegExp(`${token}: (#[0-9A-F]{6});`, 'i'))[1];
    assert.equal(valor('--ink'), ink, `${id}: ink`);
    assert.equal(valor('--fill'), swatch, `${id}: muestra`);
    for (const [texto, fondo] of [['--paper', '--ink'], ['--accent', '--ink'], ['--accent', '--surface'], ['--ash', '--surface-raised'], ['--on-fill', '--fill']]) {
      const c = contraste(valor(texto), valor(fondo));
      assert.ok(c >= 4.5, `${id}: ${texto} sobre ${fondo} da ${c.toFixed(2)}`);
    }
  }
});
