// Deleting a project. A project whose quotes never left the house can go; once a quote
// was issued the project is a record of what a customer was offered, so it can only be
// archived (project.archived_at, set through the project PUT).

import { prisma } from '../lib/prisma.js';
import { ModelPartError } from './modelParts.js';

/** Why the project cannot be deleted, or null. `issued` holds the numbers of its issued quotes. */
export function deleteProblem(project: { isDemo: boolean }, issued: string[]): string | null {
  if (project.isDemo) return 'This is the sample project of the tour. Use "Remove sample data" on the project list.';
  if (issued.length === 0) return null;
  return `This project cannot be deleted because ${issued.length === 1 ? 'a quote was' : 'quotes were'} issued from it: ${issued.join(', ')}. Archive it instead.`;
}

// --- Data access -------------------------------------------------------------

/** A quote counts as issued once it has a revision, an order pack, or a status past draft. */
const ISSUED = { OR: [{ revisions: { some: {} } }, { orderPack: { isNot: null } }, { status: { not: 'draft' } }] };

export async function issuedQuoteNumbers(projectId: string, db: Pick<typeof prisma, 'quote'> = prisma): Promise<string[]> {
  const quotes = await db.quote.findMany({ where: { projectId, ...ISSUED }, select: { number: true }, orderBy: { number: 'asc' } });
  return quotes.map(q => q.number);
}

/** Delete a project with its pumps and draft quotes. */
export async function deleteProject(id: string): Promise<void> {
  await prisma.$transaction(async tx => {
    const project = await tx.project.findUnique({ where: { id }, select: { isDemo: true } });
    if (!project) throw new ModelPartError(404, 'Project not found');
    const problem = deleteProblem(project, await issuedQuoteNumbers(id, tx));
    if (problem) throw new ModelPartError(409, problem);
    await tx.componentMaterialSelectionRecord.deleteMany({ where: { configuration: { projectId: id } } });
    // Quote lines, tests and requests go with the pumps; draft quotes go with the project
    await tx.pumpConfigurationRecord.deleteMany({ where: { projectId: id } });
    await tx.project.delete({ where: { id } });
  });
}
