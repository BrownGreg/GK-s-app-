// Texte de la notification Moments (I18N push.moments_one / push.moments_other),
// dans la langue du/de la destinataire. Sans dépendance Deno : testé par Vitest.
const TEXTES = {
  fr: { un: '{author} a partagé un moment', plusieurs: '{author} a partagé {n} moments' },
  en: { un: '{author} shared a moment', plusieurs: '{author} shared {n} moments' }
}

export function texteNotification(langue: string, author: string, n: number): string {
  const t = TEXTES[langue as 'fr' | 'en'] ?? TEXTES.fr
  return (n === 1 ? t.un : t.plusieurs).replace('{author}', author).replace('{n}', String(n))
}
