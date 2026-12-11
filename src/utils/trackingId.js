const { randomInt } = require('node:crypto');
// ============================================
// Tracking ID Generator
// ============================================

/**
 * Generate a unique tracking ID
 * Format: GRV-2026-00001 or ISS-2026-00001
 * @param {string} prefix - 'ISS' for issues, 'GRV' for grievances, 'TND' for tenders
 * @param {number} sequence - Sequential number from DB
 * @returns {string}
 */
function generateTrackingId(prefix, sequence) {
  const year = new Date().getFullYear();
  const seq = String(sequence).padStart(5, '0');
  return `${prefix}-${year}-${seq}`;
}

// Eleven digits fit the existing 20-character public ID, alongside legacy IDs.
async function createTrackedReport(prisma, prefix, create) {
  for (let attempt = 1; ; attempt++) {
    const trackingId = generateTrackingId(prefix, randomInt(10000000000, 100000000000));
    try {
      return await prisma.$transaction(tx => create(tx, trackingId));
    } catch (error) {
      const target = error.meta?.target;
      const collision = error.code === 'P2002' && Array.isArray(target)
        && target.some(field => field === 'tracking_id' || field === 'trackingId');
      if (!collision || attempt >= 3) throw error;
    }
  }
}

module.exports = { generateTrackingId, createTrackedReport };
