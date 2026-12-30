export function htmlToText(html: string): string {
  if (!html) return ''
  const spaced = html.replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, '$&\n')
  return (new DOMParser().parseFromString(spaced, 'text/html').body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}
