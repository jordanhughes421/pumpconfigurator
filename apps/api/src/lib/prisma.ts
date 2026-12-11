import { PrismaClient } from '@prisma/client';

/**
 * The one database client of the API. Every PrismaClient opens its own connection
 * pool, so a client per file could open far more connections than the database
 * allows; import this one instead of creating another.
 */
export const prisma = new PrismaClient();
