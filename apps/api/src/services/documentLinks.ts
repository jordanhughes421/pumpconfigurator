// Document links — drawings, CAD models and other documents attached to a part
// (part number), an impeller or a volute. One model and one editor for every owner.
// A link carries a number, a title, a revision and optionally a web address; files
// themselves stay in the document system they already live in.
//
// The pure functions at the top hold the rules; the functions below load and save.

import { PrismaClient } from '@prisma/client';
import { ModelPartError } from './modelParts.js';

const prisma = new PrismaClient();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// --- Pure rules --------------------------------------------------------------

export const OWNER_KINDS = ['part', 'impeller', 'volute'] as const;
export type OwnerKind = (typeof OWNER_KINDS)[number];
export const DOCUMENT_KINDS = ['drawing', 'cad', 'other'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export interface DocumentFields {
  kind?: DocumentKind;
  number?: string | null;
  title?: string | null;
  url?: string | null;
  revision?: string | null;
}

function text(v: unknown, max: number, name: string): string | null {
  if (v === null) return null;
  if (typeof v !== 'string' || v.trim().length > max) throw new ModelPartError(400, `${name} must be text of at most ${max} characters`);
  return v.trim() || null;
}

/** A link must open in a browser: only http and https addresses are accepted. */
export function cleanUrl(v: unknown): string | null {
  const s = text(v, 1000, 'Link');
  if (s === null) return null;
  let url: URL;
  try { url = new URL(s); } catch { throw new ModelPartError(400, 'The link must be a full web address starting with https://'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ModelPartError(400, 'The link must start with https:// or http://');
  return url.toString();
}

/** Validate the fields of a document link sent by a client. */
export function parseDocument(input: Record<string, unknown> | null | undefined): DocumentFields {
  const out: DocumentFields = {};
  if (!input) return out;
  if (input.kind !== undefined) {
    if (!(DOCUMENT_KINDS as readonly unknown[]).includes(input.kind)) throw new ModelPartError(400, `Kind must be one of: ${DOCUMENT_KINDS.join(', ')}`);
    out.kind = input.kind as DocumentKind;
  }
  if (input.number !== undefined) out.number = text(input.number, 100, 'Number');
  if (input.title !== undefined) out.title = text(input.title, 200, 'Title');
  if (input.revision !== undefined) out.revision = text(input.revision, 10, 'Revision');
  if (input.url !== undefined) out.url = cleanUrl(input.url);
  return out;
}

/** A link needs something to show: a number, a title or an address. */
export function emptyDocumentProblem(d: { number?: string | null; title?: string | null; url?: string | null }): string | null {
  return d.number || d.title || d.url ? null : 'Enter a number, a title or a link';
}

export interface DocumentRow {
  id: string;
  owner_kind: string;
  owner_id: string;
  kind: string;
  number: string | null;
  title: string | null;
  url: string | null;
  revision: string | null;
}

// --- Data access -------------------------------------------------------------

const toRow = (d: { id: string; ownerKind: string; ownerId: string; kind: string; number: string | null; title: string | null; url: string | null; revision: string | null }): DocumentRow => ({
  id: d.id, owner_kind: d.ownerKind, owner_id: d.ownerId, kind: d.kind, number: d.number, title: d.title, url: d.url, revision: d.revision,
});

/** Check the owner exists. A part that uses a shared part resolves to the owning part. */
async function resolveOwner(ownerKind: unknown, ownerId: unknown): Promise<{ ownerKind: OwnerKind; ownerId: string }> {
  if (!(OWNER_KINDS as readonly unknown[]).includes(ownerKind)) throw new ModelPartError(400, `ownerKind must be one of: ${OWNER_KINDS.join(', ')}`);
  if (typeof ownerId !== 'string' || !UUID.test(ownerId)) throw new ModelPartError(400, 'ownerId must be a valid id');
  const kind = ownerKind as OwnerKind;
  if (kind === 'part') {
    const part = await prisma.part.findUnique({ where: { id: ownerId } });
    if (!part) throw new ModelPartError(404, 'Part not found');
    return { ownerKind: kind, ownerId: part.sharedPartId ?? part.id };
  }
  const found = kind === 'impeller'
    ? await prisma.impellerGeometry.findUnique({ where: { id: ownerId }, select: { id: true } })
    : await prisma.voluteGeometry.findUnique({ where: { id: ownerId }, select: { id: true } });
  if (!found) throw new ModelPartError(404, `${kind === 'impeller' ? 'Impeller' : 'Volute'} not found`);
  return { ownerKind: kind, ownerId };
}

export async function listDocuments(ownerKind: unknown, ownerId: unknown) {
  const owner = await resolveOwner(ownerKind, ownerId);
  const rows = await prisma.documentLink.findMany({ where: owner, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] });
  return { owner_kind: owner.ownerKind, owner_id: owner.ownerId, documents: rows.map(toRow) };
}

/** Documents of many owners at once, keyed by owner id. For lists such as the BOM. */
export async function documentsFor(ownerKind: OwnerKind, ownerIds: string[]): Promise<Map<string, DocumentRow[]>> {
  const out = new Map<string, DocumentRow[]>();
  if (ownerIds.length === 0) return out;
  const rows = await prisma.documentLink.findMany({
    where: { ownerKind, ownerId: { in: [...new Set(ownerIds)] } },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  for (const r of rows) out.set(r.ownerId, [...(out.get(r.ownerId) ?? []), toRow(r)]);
  return out;
}

export async function createDocument(ownerKind: unknown, ownerId: unknown, input: Record<string, unknown>) {
  const owner = await resolveOwner(ownerKind, ownerId);
  const fields = parseDocument(input);
  const problem = emptyDocumentProblem(fields);
  if (problem) throw new ModelPartError(400, problem);
  const count = await prisma.documentLink.count({ where: owner });
  if (count >= 50) throw new ModelPartError(409, 'A record can have at most 50 documents');
  await prisma.documentLink.create({ data: { ...owner, ...fields, sortOrder: count } });
  return listDocuments(owner.ownerKind, owner.ownerId);
}

async function loadDocument(id: string) {
  const doc = UUID.test(id) ? await prisma.documentLink.findUnique({ where: { id } }) : null;
  if (!doc) throw new ModelPartError(404, 'Document not found');
  return doc;
}

export async function updateDocument(id: string, input: Record<string, unknown>) {
  const doc = await loadDocument(id);
  const fields = parseDocument(input);
  const problem = emptyDocumentProblem({ ...doc, ...fields });
  if (problem) throw new ModelPartError(400, problem);
  await prisma.documentLink.update({ where: { id }, data: fields });
  return listDocuments(doc.ownerKind, doc.ownerId);
}

export async function deleteDocument(id: string) {
  const doc = await loadDocument(id);
  await prisma.documentLink.delete({ where: { id } });
  return listDocuments(doc.ownerKind, doc.ownerId);
}
