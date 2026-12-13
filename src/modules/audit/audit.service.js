const { prisma } = require('../../config/database');
const { verifyChain } = require('../../utils/hashChain');
const { serializeBigInt } = require('../../utils/serializer');

async function runChainVerification() {
  try {
    return await prisma.$transaction(async tx => {
      let previous = null;
      let totalEvents = 0;
      let legacyEvents = 0;
      // Read one consistent snapshot without retaining the whole ledger.
      for (;;) {
        const batch = await tx.auditEvent.findMany({
          where: previous ? { id: { gt: previous.id } } : {},
          orderBy: { id: 'asc' }, take: 256,
        });
        if (!batch.length) break;
        const check = verifyChain(batch, previous, legacyEvents === totalEvents);
        if (!check.valid) {
          return { ...check, totalEvents: await tx.auditEvent.count(), verifiedAt: new Date().toISOString() };
        }
        legacyEvents += check.legacyEvents;
        totalEvents += batch.length;
        previous = batch.at(-1);
        if (batch.length < 256) break;
      }
      return {
        valid: true, totalEvents, legacyEvents, brokenAt: null,
        message: totalEvents ? `Chain of ${totalEvents} events is intact` : 'Empty chain is valid',
        verifiedAt: new Date().toISOString(),
      };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  } catch (cause) {
    throw Object.assign(new Error('Audit verification is unavailable', { cause }), { statusCode: 503 });
  }
}

async function getEntityAuditTrail(entityType, entityId) {
  try {
    const events = await prisma.auditEvent.findMany({
      where: {
        entityType,
        entityId: String(entityId),
      },
      orderBy: { timestamp: 'asc' },
      select: {
        id: true, timestamp: true, action: true, entityType: true, entityId: true,
        prevHash: true, hash: true,
      },
    });

    return serializeBigInt(events);
  } catch (cause) {
    throw Object.assign(new Error("Audit activity unavailable", { cause }), { statusCode: 503 });
  }
}

async function getRecentActivity(limit = 50) {
  try {
    const events = await prisma.auditEvent.findMany({
      take: limit,
      orderBy: { id: 'desc' },
      include: {
        user: { select: { id: true, name: true, role: true } },
      },
    });

    return serializeBigInt(events);
  } catch (cause) {
    throw Object.assign(new Error("Audit activity unavailable", { cause }), { statusCode: 503 });
  }
}

module.exports = {
  runChainVerification,
  getEntityAuditTrail,
  getRecentActivity,
};
