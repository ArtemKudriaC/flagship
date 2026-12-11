export function noteParts(line: string): { date: string; text: string } {
  const m = /^-\s+(\d{4}-\d{2}-\d{2})\s+(?:t\d+\s+)?([\s\S]*)$/.exec(line)
  return m ? { date: m[1], text: m[2] } : { date: '', text: line.replace(/^-\s+/, '') }
}
