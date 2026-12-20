/**
 * Query normalization for adn_search_docs. The bundled docs are English;
 * users (and agents passing their words through) often ask in French,
 * Spanish, or German. This maps the product's core vocabulary to English
 * search terms and drops filler words, so "Hörprobe für alle und die
 * Vollversion nach dem Kauf" finds the gated-playback guide.
 */

/** Lowercase and strip diacritics: "Aperçu" -> "apercu", "Hörprobe" -> "horprobe". */
export function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
}

const STOPWORDS = new Set(
  `a an and are as at be by can do does for from how i in is it me my of on or the to this that what when where which who why with will you your
  au aux avec ce ces dans de des du elle en est et il je la le les leur mais me mes mon ne nous on ou par pas pour qu que qui sa se ses son sur ta te tes ton tu un une vos votre
  al como con cual cuando de del el ella en es esta este hay la las lo los mi mis para pero por que se sin su sus te tu un una uno y yo
  alle am an auf aus bei das dem den der des die du ein eine einen einem er es fur hat hatte ich im in ist mein meine mit nach nicht oder sie und von vom wie wir zu zum zur`.split(/\s+/),
);

/** Folded stem (prefix) -> English search terms. */
const VOCABULARY: Array<[string, string[]]> = [
  // preview / full version / purchase / sign-in
  ['apercu', ['preview']], ['extrait', ['preview']], ['previa', ['preview']], ['muestra', ['preview']],
  ['horprobe', ['preview']], ['hoerprobe', ['preview']], ['vorschau', ['preview']], ['ausschnitt', ['preview']],
  ['complet', ['full']], ['integral', ['full']], ['vollversion', ['full']], ['vollstandig', ['full']],
  ['achat', ['purchase', 'buy']], ['achet', ['purchase', 'buy']], ['compra', ['purchase', 'buy']], ['comprador', ['purchase', 'buy']],
  ['kauf', ['purchase', 'buy']], ['gekauft', ['purchase', 'buy']], ['bezahl', ['purchase', 'paid']], ['paiement', ['purchase', 'paid']],
  ['pago', ['purchase', 'paid']], ['payant', ['paid']], ['connexion', ['login', 'sign']], ['connecte', ['login', 'sign']],
  ['sesion', ['login', 'sign']], ['anmeld', ['login', 'sign']], ['eingeloggt', ['login', 'sign']], ['membre', ['members']],
  ['miembro', ['members']], ['mitglied', ['members']],
  // components and look
  ['lecteur', ['player']], ['reproductor', ['player']], ['abspiel', ['player']],
  ['couleur', ['color', 'theme']], ['farbe', ['color', 'theme']], ['tema', ['theme']], ['thema', ['theme']], ['sombre', ['dark']],
  ['oscuro', ['dark']], ['dunkel', ['dark']], ['police', ['font']], ['fuente', ['font']], ['schrift', ['font']],
  ['enregistr', ['recorder', 'record']], ['grab', ['recorder', 'record']], ['aufnahm', ['recorder', 'record']], ['aufnehm', ['recorder', 'record']],
  ['envoi', ['upload']], ['envoy', ['upload']], ['telever', ['upload']], ['subir', ['upload']], ['subida', ['upload']], ['hochlad', ['upload']],
  ['telecharg', ['download']], ['descarg', ['download']], ['herunterlad', ['download']],
  // library
  ['album', ['collection']], ['coleccion', ['collection']], ['sammlung', ['collection']], ['piste', ['track']],
  ['pista', ['track']], ['cancion', ['track']], ['chanson', ['track']], ['titel', ['track']], ['episod', ['episode', 'podcast']], ['folge', ['episode', 'podcast']],
  ['cle', ['key']], ['clave', ['key']], ['schlussel', ['key']], ['preregl', ['output', 'preset']], ['preajust', ['output', 'preset']],
  ['sortie', ['output']], ['salida', ['output']], ['ausgabe', ['output']], ['qualite', ['quality']], ['calidad', ['quality']], ['qualitat', ['quality']],
  // transcription
  ['transcri', ['transcription', 'transcribe']], ['transkri', ['transcription', 'transcribe']], ['sous', ['captions']],
  ['subtitul', ['captions', 'transcription']], ['untertitel', ['captions', 'transcription']], ['sprach', ['voice']], ['voix', ['voice']], ['voz', ['voice']],
  // reporting and billing
  ['ecoute', ['plays', 'listens']], ['escucha', ['plays', 'listens']], ['reproduccion', ['plays']], ['wiedergabe', ['plays']], ['abgespielt', ['plays']],
  ['rapport', ['usage', 'report']], ['statisti', ['usage', 'report']], ['informe', ['usage', 'report']], ['estadistic', ['usage', 'report']],
  ['bericht', ['usage', 'report']], ['nutzung', ['usage']], ['auswertung', ['usage', 'report']], ['cout', ['cost', 'pricing']],
  ['prix', ['pricing']], ['coste', ['cost', 'pricing']], ['costo', ['cost', 'pricing']], ['precio', ['pricing']], ['kosten', ['cost', 'pricing']],
  ['preis', ['pricing']], ['stockage', ['storage']], ['almacen', ['storage']], ['speicher', ['storage']], ['facture', ['billing']],
  ['factura', ['billing']], ['rechnung', ['billing']], ['essai', ['trial']], ['prueba', ['trial']], ['testphase', ['trial']],
]

/** Search terms for a query: folded words minus filler, plus English equivalents. */
export function queryTerms(query: string): string[] {
  const terms = new Set<string>();
  for (const word of fold(query).split(/[^\p{L}\p{N}_]+/u)) {
    if (word.length < 2 || STOPWORDS.has(word)) continue;
    terms.add(word);
    for (const [stem, english] of VOCABULARY) {
      if (word.startsWith(stem)) for (const t of english) terms.add(t);
    }
  }
  return [...terms];
}
