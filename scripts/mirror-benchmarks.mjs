#!/usr/bin/env node
// Mirrors posi-data's benchmark snapshots (benchmarks/<id>/, GLOBAL-BENCHMARK-1.0-SPEC.md) into benchmarks/ here and
// writes benchmarks/index.json, the list a client starts from.
//
//   node scripts/mirror-benchmarks.mjs <posi-data checkout>
//
// A snapshot holds totals only: posi-data does not publish its list of journals. Every file is checked against the
// SHA-256 in its manifest. A mirrored snapshot is never changed or removed: if posi-data's copy differs from the one
// already here, nothing is written and the run fails. A snapshot marked `shadow` in posi-data is listed as
// "experimental", and `current` names only a snapshot in force, so a shadow is never the default.
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

const src = process.argv[2] && join(process.argv[2], 'benchmarks')
if (!src) { console.error('usage: mirror-benchmarks.mjs <posi-data checkout>'); process.exit(1) }
const OUT = 'benchmarks'
const ID = /^GB-\d{4}(-shadow)?\.\d+$/
const fail = m => { console.error(`mirror-benchmarks: ${m}`); process.exit(1) }
const ids = dir => existsSync(dir) ? readdirSync(dir).filter(d => ID.test(d)) : []

const found = ids(src)
const gone = ids(OUT).filter(id => !found.includes(id))
if (gone.length) fail(`posi-data no longer has ${gone.join(', ')}`)

const writes = []
const snapshots = found.map(id => {
  const manifest = JSON.parse(readFileSync(join(src, id, 'manifest.json'), 'utf-8'))
  if (manifest.snapshot_id !== id) fail(`${id}: its manifest names ${manifest.snapshot_id}`)
  if (typeof manifest.shadow !== 'boolean') fail(`${id}: its manifest does not say whether it is a shadow`)
  for (const name of ['manifest.json', ...Object.keys(manifest.files)]) {
    if (!/^[a-z-]+\.json$/.test(name)) fail(`${id}: unexpected file name ${name}`)
    const body = readFileSync(join(src, id, name))
    if (name !== 'manifest.json' && createHash('sha256').update(body).digest('hex') !== manifest.files[name]) fail(`${id}/${name} does not match its manifest`)
    const to = join(OUT, id, name)
    if (!existsSync(to)) writes.push([to, body])
    else if (!readFileSync(to).equals(body)) fail(`${id}/${name} differs from the published copy; a snapshot is never edited`)
  }
  return {
    id, status: manifest.shadow ? 'experimental' : 'in_force', metric_year: manifest.metric_year, method: manifest.method,
    ranking_indicator: manifest.ranking_indicator, created: manifest.created, replaces: manifest.replaces ?? null, replaced_by: null,
    because: manifest.because ?? null, populations: JSON.parse(readFileSync(join(src, id, 'populations.json'), 'utf-8')),
    manifest: `/benchmarks/${id}/manifest.json`, files: Object.keys(manifest.files).map(f => `/benchmarks/${id}/${f}`),
  }
})
for (const s of snapshots) {
  if (!s.replaces) continue
  const old = snapshots.find(x => x.id === s.replaces)
  if (!old) fail(`${s.id} replaces ${s.replaces}, which does not exist`)
  if (old.replaced_by) fail(`${old.id} is replaced by both ${old.replaced_by} and ${s.id}`)
  old.replaced_by = s.id
}
const revision = s => Number(s.id.split('.').pop())
snapshots.sort((a, b) => b.metric_year - a.metric_year || a.status.localeCompare(b.status) * -1 || revision(b) - revision(a))
const newest = status => snapshots.find(s => s.status === status && !s.replaced_by)?.id ?? null

for (const [to, body] of writes) { mkdirSync(join(to, '..'), { recursive: true }); writeFileSync(to, body) }
if (snapshots.length) {
  mkdirSync(OUT, { recursive: true })
  writeFileSync(join(OUT, 'index.json'), JSON.stringify({
    note: 'Snapshots of the comparison population (GLOBAL-BENCHMARK-1.0). An experimental snapshot is not used by any published rank, quartile or zone. Totals only: no list of journals is published.',
    specification: 'https://github.com/WENSHAO521/posi-data/blob/master/GLOBAL-BENCHMARK-1.0-SPEC.md',
    current: newest('in_force'),
    current_experimental: newest('experimental'),
    snapshots,
  }, null, 1) + '\n')
}
console.log(`mirror-benchmarks: ${snapshots.length} snapshots, ${writes.length} new files`)
