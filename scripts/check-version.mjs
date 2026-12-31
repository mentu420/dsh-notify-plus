#!/usr/bin/env node
/** Assert the release tag matches package.json. */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const reference = process.argv[2] ?? process.env.GITHUB_REF_NAME ?? ''
if (reference === '') { console.error('check-version: no tag supplied'); process.exit(1) }
const tag = reference.replace(/^refs\/tags\//u, '').replace(/^v/u, '')
if (tag !== manifest.version) { console.error(`check-version: tag ${reference} does not match package.json ${manifest.version}`); process.exit(1) }
console.log(`check-version: ${reference} matches ${manifest.name}@${manifest.version}`)
