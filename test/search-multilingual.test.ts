import { describe, expect, it } from 'vitest';
import { loadDocStore } from '../src/docs/load-node.js';
import { fold, queryTerms } from '../src/docs/multilingual.js';

const store = loadDocStore();
const top = (q: string, n = 3) => store.searchDocs(q, n).map((h) => h.title).join(' | ');

describe('multilingual docs search', () => {
  it('folds accents and drops filler words', () => {
    expect(fold('Hörprobe Aperçu')).toBe('horprobe apercu');
    expect(queryTerms('la version complète de mon album')).toEqual(
      expect.arrayContaining(['version', 'complete', 'full', 'album', 'collection']),
    );
    expect(queryTerms('la de y und')).toEqual([]);
  });

  it.each([
    ['en', 'show a preview to everyone and the full track after purchase'],
    ['fr', 'mettre un aperçu sur la page et la version complète après achat'],
    ['es', 'vista previa para todos y la versión completa después de comprar'],
    ['de', 'Hörprobe für alle und die Vollversion nach dem Kauf'],
  ])('preview-then-full in %s finds the gated-playback guide', (_lang, q) => {
    expect(top(q)).toMatch(/gated-playback/);
  });

  it.each([
    ['fr', 'combien d’écoutes a eu mon album le mois dernier'],
    ['es', 'cuántas escuchas tuvo mi álbum el mes pasado'],
    ['de', 'wie viele Wiedergaben hatte mein Album letzten Monat'],
  ])('listen counts in %s find usage reporting', (_lang, q) => {
    expect(top(q, 5)).toMatch(/usage|plays|reporting/i);
  });

  it.each([
    ['fr', 'transcrire un épisode de podcast'],
    ['es', 'transcribir un episodio de podcast'],
    ['de', 'eine Podcast-Folge transkribieren'],
  ])('transcription in %s finds the transcription guide', (_lang, q) => {
    expect(top(q)).toMatch(/transcri/i);
  });

  it.each([
    ['fr', 'changer les couleurs du lecteur'],
    ['es', 'cambiar los colores del reproductor'],
    ['de', 'die Farben des Players ändern'],
  ])('player colors in %s find the web components guide', (_lang, q) => {
    expect(top(q)).toMatch(/web-components|player/i);
  });
});
