import { app, BrowserWindow, dialog, shell } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join, parse } from 'path'
import type { InterviewReport, SessionRecord } from '../../shared/types'

const dir = (): string => {
  const d = join(app.getPath('userData'), 'sessions')
  mkdirSync(d, { recursive: true })
  return d
}
const jsonPath = (id: string): string => join(dir(), `${id}.json`)
const videoPath = (id: string): string => join(dir(), `${id}.webm`)
const safeId = (id: string): string => {
  if (!/^[\w-]+$/.test(id)) throw new Error('Invalid session id')
  return id
}

export function saveSession(rec: Omit<SessionRecord, 'id' | 'hasVideo'>, video?: Uint8Array): SessionRecord {
  const id = `${rec.startedAt.replace(/[^\d]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`
  const full: SessionRecord = { ...rec, id, hasVideo: !!video && video.byteLength > 0 }
  if (full.hasVideo) writeFileSync(videoPath(id), video!)
  writeFileSync(jsonPath(id), JSON.stringify(full, null, 2))
  return full
}

export function setSessionReport(id: string, report: InterviewReport): void {
  const rec = getSession(id)
  if (rec) writeFileSync(jsonPath(safeId(id)), JSON.stringify({ ...rec, report }, null, 2))
}

export function getSession(id: string): SessionRecord | null {
  const p = jsonPath(safeId(id))
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as SessionRecord) : null
}

export function listSessions(): SessionRecord[] {
  return readdirSync(dir())
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        return JSON.parse(readFileSync(join(dir(), f), 'utf8')) as SessionRecord
      } catch {
        return null
      }
    })
    .filter((r): r is SessionRecord => !!r)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

export function sessionVideo(id: string): Uint8Array | null {
  const p = videoPath(safeId(id))
  return existsSync(p) ? readFileSync(p) : null
}

export function deleteSession(id: string): void {
  rmSync(jsonPath(safeId(id)), { force: true })
  rmSync(videoPath(id), { force: true })
}

const modeTitle = (r: SessionRecord): string =>
  r.mode.kind === 'full' ? 'Full interview' : `${r.mode.topic[0].toUpperCase()}${r.mode.topic.slice(1)} pit interview`

const list = (items: string[]): string => (items.length ? items.map((i) => `- ${i}`).join('\n') : '- (none)')

function toMarkdown(r: SessionRecord): string {
  const out = [`# ${modeTitle(r)}`, `${new Date(r.startedAt).toLocaleString()} · ${Math.round(r.durationSec / 60)} min · ${r.interaction} mode`]
  if (r.report) {
    const c = r.report
    out.push('## Summary', c.summary, '## Strengths', list(c.strengths), '## Improvements', list(c.improvements), '## Practice next', list(c.practiceNext))
    out.push('## Rubric criteria', c.criteria.map((x) => `- **${x.text}**: ${x.level.replace('_', ' ')}${x.evidence ? ` (${x.evidence})` : ''}`).join('\n'))
  }
  out.push('## Transcript', r.turns.map((t) => `**${t.role === 'judge' ? 'Judge' : 'You'}:** ${t.text}`).join('\n\n'))
  return out.join('\n\n') + '\n'
}

export async function exportSession(id: string): Promise<string | null> {
  const rec = getSession(id)
  if (!rec) throw new Error('Session not found')
  const win = BrowserWindow.getFocusedWindow() ?? undefined
  const opts = { defaultPath: `ftc-interview-${rec.startedAt.slice(0, 10)}.md`, filters: [{ name: 'Markdown', extensions: ['md'] }] }
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  if (res.canceled || !res.filePath) return null
  writeFileSync(res.filePath, toMarkdown(rec))
  if (rec.hasVideo) {
    const f = parse(res.filePath)
    copyFileSync(videoPath(id), join(f.dir, `${f.name}.webm`))
  }
  shell.showItemInFolder(res.filePath)
  return res.filePath
}

export const openDataFolder = (): Promise<string> => shell.openPath(app.getPath('userData'))
