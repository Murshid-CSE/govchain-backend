const { prisma } = require('../../config/database');
const { createTrackedReport } = require('../../utils/trackingId');
const { parsePagination, buildPaginationMeta } = require('../../utils/pagination');
const { recordAuditEvent } = require('../../middleware/auditLogger');

const { v5: uuidv5 } = require('uuid');
const { createHash } = require('node:crypto');
const { readReceipt } = require('../../utils/uploadReceipt');

async function createIssue(data, userId, ipAddress = null) {
  // Derive a stable, account-scoped primary key without changing legacy issue IDs.
  const issueId = data.submissionId ? uuidv5(data.submissionId, userId) : undefined;
  const fingerprint = issueId ? createHash('sha256').update(JSON.stringify(data)).digest('hex') : undefined;
  return createTrackedReport(prisma, 'ISS', async (tx, trackingId) => {
    if (issueId) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${issueId}, 1))`;
      const prior = await tx.issue.findUnique({ where: { id: issueId } });
      if (prior) {
        const event = await tx.auditEvent.findFirst({
          where: { entityId: issueId, action: 'ISSUE_CREATED' },
        });
        if (prior.citizenId !== userId || event?.details?.fingerprint !== fingerprint) {
          throw Object.assign(new Error('Submission already used for a different report'), { statusCode: 409 });
        }
        return prior;
      }
    }
    const attachments = (data.attachmentReceipts || []).map(token => {
      const { filename, originalName, mimeType, sizeBytes, url } = readReceipt(token, userId);
      return { filename, originalName, mimeType, sizeBytes, storagePath: url, isPublic: data.isPublic ?? true };
    });
    const issue = await tx.issue.create({
      data: {
        id: issueId,
        trackingId,
        attachments: attachments.length ? { create: attachments } : undefined,
        title: data.title,
        description: data.description,
        category: data.category,
        priority: data.priority || 'medium',
        locationText: data.locationText || null,
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        ward: data.ward || null,
        isPublic: data.isPublic !== undefined ? data.isPublic : true,
        citizenId: userId,
        departmentId: data.departmentId || null,
        status: 'submitted',
      },
      include: {
        citizen: { select: { id: true, name: true } },
        department: { select: { id: true, name: true, slug: true } },
      },
    });

    await recordAuditEvent({
      userId,
      action: 'ISSUE_CREATED',
      entityType: 'issue',
      entityId: issue.id,
      details: { ...(fingerprint && { fingerprint }), trackingId: issue.trackingId, title: issue.title, category: issue.category },
      ipAddress,
    }, tx);

    return issue;
  });
}

async function listPublicIssues(filters = {}) {
  const { page, limit, skip } = parsePagination(filters);
  const { status, category, departmentId, search, ward } = filters;

  const where = {
    isPublic: true,
  };

  if (status) {
    where.status = status;
  } else {
    // Only show published/verified/active/resolved public issues by default
    where.status = {
      in: ['submitted', 'published', 'verified', 'assigned', 'in_progress', 'resolved', 'closed'],
    };
  }

  if (category) where.category = category;
  if (departmentId) where.departmentId = departmentId;
  if (ward) where.ward = { contains: ward, mode: 'insensitive' };
  if (search) {
    where.OR = [
      { title: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
      { trackingId: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [total, issues] = await Promise.all([
    prisma.issue.count({ where }),
    prisma.issue.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        citizen: { select: { id: true, name: true } },
        department: { select: { id: true, name: true, slug: true } },
        attachments: { select: { id: true, filename: true, mimeType: true, sizeBytes: true } },
        _count: { select: { supports: true, comments: true } },
      },
    }),
  ]);

  return {
    issues,
    meta: buildPaginationMeta(total, page, limit),
  };
}

function visibleIssues(viewer) {
  if (!viewer) return { isPublic: true };
  if (['admin', 'moderator'].includes(viewer.role)) return {};
  const allowed = [{ isPublic: true }, { citizenId: viewer.id }];
  if (viewer.role === 'official' && viewer.departmentId) allowed.push({ departmentId: viewer.departmentId });
  return { OR: allowed };
}

async function getIssueById(id, viewer) {
  const issue = await prisma.issue.findUnique({
    where: { id, ...visibleIssues(viewer) },
    include: {
      citizen: { select: { id: true, name: true } },
      department: { select: { id: true, name: true, slug: true } },
      attachments: true,
      comments: {
        where: { isHidden: false },
        orderBy: { createdAt: 'asc' },
        include: { user: { select: { id: true, name: true, role: true } } },
      },
      tasks: {
        select: {
          id: true,
          title: true,
          status: true,
          dueDate: true,
          completedAt: true,
          events: {
            where: { isPublic: true },
            orderBy: { createdAt: 'desc' },
            select: { id: true, action: true, fromStatus: true, toStatus: true, note: true, createdAt: true },
          },
        },
      },
      _count: { select: { supports: true, comments: true } },
    },
  });

  if (!issue) {
    const error = new Error('Issue not found');
    error.statusCode = 404;
    throw error;
  }

  return issue;
}

async function updateIssue(id, data, userId, ipAddress = null) {
  const existing = await prisma.issue.findUnique({ where: { id } });

  if (!existing) {
    const error = new Error('Issue not found');
    error.statusCode = 404;
    throw error;
  }

  if (existing.citizenId !== userId) {
    const error = new Error('Not authorized to update this issue');
    error.statusCode = 403;
    throw error;
  }

  // Citizens can only edit if status is still draft or submitted
  if (!['draft', 'submitted'].includes(existing.status)) {
    const error = new Error('Cannot edit an issue once under review or processed');
    error.statusCode = 400;
    throw error;
  }

  const updated = await prisma.issue.update({
    where: { id },
    data,
    include: {
      citizen: { select: { id: true, name: true } },
      department: { select: { id: true, name: true } },
    },
  });

  await recordAuditEvent({
    userId,
    action: 'ISSUE_UPDATED',
    entityType: 'issue',
    entityId: id,
    details: data,
    ipAddress,
  });

  return updated;
}

async function addComment(issueId, userId, content, isOfficial = false, ipAddress = null) {
  const issue = await prisma.issue.findUnique({ where: { id: issueId } });
  if (!issue) {
    const error = new Error('Issue not found');
    error.statusCode = 404;
    throw error;
  }

  const [comment] = await prisma.$transaction([
    prisma.issueComment.create({
      data: {
        issueId,
        userId,
        content,
        isOfficial,
      },
      include: {
        user: { select: { id: true, name: true, role: true } },
      },
    }),
    prisma.issue.update({
      where: { id: issueId },
      data: { commentCount: { increment: 1 } },
    }),
  ]);

  await recordAuditEvent({
    userId,
    action: 'COMMENT_ADDED',
    entityType: 'issue',
    entityId: issueId,
    details: { commentId: comment.id, isOfficial },
    ipAddress,
  });

  return comment;
}

async function supportIssue(issueId, userId, ipAddress = null) {
  const issue = await prisma.issue.findUnique({ where: { id: issueId } });
  if (!issue) {
    const error = new Error('Issue not found');
    error.statusCode = 404;
    throw error;
  }

  const existingSupport = await prisma.issueSupport.findUnique({
    where: {
      issueId_userId: { issueId, userId },
    },
  });

  if (existingSupport) {
    const error = new Error('You have already supported this issue');
    error.statusCode = 409;
    throw error;
  }

  await prisma.$transaction([
    prisma.issueSupport.create({
      data: { issueId, userId },
    }),
    prisma.issue.update({
      where: { id: issueId },
      data: { supportCount: { increment: 1 } },
    }),
  ]);

  await recordAuditEvent({
    userId,
    action: 'ISSUE_SUPPORTED',
    entityType: 'issue',
    entityId: issueId,
    ipAddress,
  });

  return { supported: true };
}

async function unsupportIssue(issueId, userId, ipAddress = null) {
  const existingSupport = await prisma.issueSupport.findUnique({
    where: {
      issueId_userId: { issueId, userId },
    },
  });

  if (!existingSupport) {
    const error = new Error('You have not supported this issue');
    error.statusCode = 404;
    throw error;
  }

  await prisma.$transaction([
    prisma.issueSupport.delete({
      where: { issueId_userId: { issueId, userId } },
    }),
    prisma.issue.update({
      where: { id: issueId },
      data: { supportCount: { decrement: 1 } },
    }),
  ]);

  return { supported: false };
}

async function followIssue(issueId, userId) {
  await prisma.issueFollow.upsert({
    where: { issueId_userId: { issueId, userId } },
    create: { issueId, userId },
    update: {},
  });
  return { following: true };
}

async function unfollowIssue(issueId, userId) {
  await prisma.issueFollow.deleteMany({
    where: { issueId, userId },
  });
  return { following: false };
}

async function getMyIssues(userId, filters = {}) {
  const { page, limit, skip } = parsePagination(filters);

  const [total, issues] = await Promise.all([
    prisma.issue.count({ where: { citizenId: userId } }),
    prisma.issue.findMany({
      where: { citizenId: userId },
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        department: { select: { id: true, name: true, slug: true } },
        _count: { select: { supports: true, comments: true } },
      },
    }),
  ]);

  return {
    issues,
    meta: buildPaginationMeta(total, page, limit),
  };
}

async function trackIssue(trackingId, viewer) {
  const issue = await prisma.issue.findUnique({
    where: { trackingId, ...visibleIssues(viewer) },
    include: {
      department: { select: { id: true, name: true, slug: true } },
      tasks: {
        select: {
          id: true,
          title: true,
          status: true,
          dueDate: true,
          events: {
            where: { isPublic: true },
            orderBy: { createdAt: 'desc' },
          },
        },
      },
    },
  });

  if (!issue) {
    const error = new Error(`No issue found with tracking ID: ${trackingId}`);
    error.statusCode = 404;
    throw error;
  }

  return issue;
}

module.exports = {
  createIssue,
  listPublicIssues,
  getIssueById,
  updateIssue,
  addComment,
  supportIssue,
  unsupportIssue,
  followIssue,
  unfollowIssue,
  getMyIssues,
  trackIssue,
};
