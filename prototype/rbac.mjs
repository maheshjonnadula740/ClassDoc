/**
 * Single source of truth for ClassHub's rank hierarchy and permission abstraction.
 *
 * Higher rank inherits read/base capabilities while write capabilities stay explicit.
 * Every route in server.mjs calls `can(user, action, resource)` instead of duplicating role checks.
 */

export const ROLE_RANKS = {
  student: 10,
  cr_admin: 20,
  faculty: 30,
  hod: 35,
  principal: 38,
  main_admin: 40,
};

export const ROLE_META = [
  {
    role: 'student',
    rank: 10,
    label: 'Student',
    scope: 'Own section',
    capabilities: 'Read materials, notices, timetable & CMS · Submit assignments',
  },
  {
    role: 'cr_admin',
    rank: 20,
    label: 'CR Admin',
    scope: 'Own section',
    capabilities: 'Student access + Post own-section notices · Draft/publish CMS pages',
  },
  {
    role: 'faculty',
    rank: 30,
    label: 'Faculty',
    scope: 'All sections (owned subjects)',
    capabilities: 'Publish materials · Create & grade own-subject assignments · Promote CRs',
  },
  {
    role: 'hod',
    rank: 35,
    label: 'HOD',
    scope: 'Department (all sections)',
    capabilities: 'Faculty oversight · Approve Faculty & CR positions · Department notices',
  },
  {
    role: 'principal',
    rank: 38,
    label: 'Principal',
    scope: 'Institution-wide',
    capabilities: 'Institutional oversight · Approve HOD, Faculty & CR positions',
  },
  {
    role: 'main_admin',
    rank: 40,
    label: 'Main Admin',
    scope: 'Global (all sections & ranks)',
    capabilities: 'Full control over notices, materials, assignments, grading, CMS & roles',
  },
];

export function rankOf(userOrRole) {
  const role = typeof userOrRole === 'string' ? userOrRole : userOrRole?.role;
  return ROLE_RANKS[role] ?? 0;
}

export function hasMinRank(user, minRole) {
  return rankOf(user) >= rankOf(minRole);
}

export function outranks(actor, target) {
  return rankOf(actor) > rankOf(target);
}

/**
 * Unified permission gate.
 * Actions:
 *  - 'announcement.create'  { sectionIds }
 *  - 'announcement.delete'  { authorId }
 *  - 'material.manage'      { subjectFacultyId }
 *  - 'assignment.create'    { subjectFacultyId }
 *  - 'assignment.submit'    { isTargeted }
 *  - 'assignment.grade'     { subjectFacultyId }
 *  - 'cms.edit'             {}
 *  - 'storage.presign'      {}
 */
export function can(user, action, resource = {}) {
  if (!user) return false;
  if (user.role === 'main_admin') return true;

  switch (action) {
    case 'announcement.create': {
      const ids = Array.isArray(resource.sectionIds) ? resource.sectionIds : [];
      if (ids.length === 0) return false;
      if (hasMinRank(user, 'faculty')) return true;
      if (user.role === 'cr_admin') {
        return ids.every((id) => id === user.section_id);
      }
      return false;
    }

    case 'announcement.delete':
      return resource.authorId === user.id;

    case 'material.manage':
    case 'assignment.create':
    case 'assignment.grade':
      return user.role === 'faculty' && resource.subjectFacultyId === user.id;

    case 'assignment.submit':
      return (user.role === 'student' || user.role === 'cr_admin') && Boolean(resource.isTargeted);

    case 'cms.edit':
    case 'storage.presign':
      return hasMinRank(user, 'cr_admin');

    default:
      return false;
  }
}

export function permissionsSnapshot(user) {
  return {
    rank: rankOf(user),
    can_post_announcement: hasMinRank(user, 'cr_admin'),
    can_publish_material: hasMinRank(user, 'faculty'),
    can_create_assignment: hasMinRank(user, 'faculty'),
    can_edit_cms: can(user, 'cms.edit'),
    can_presign_storage: can(user, 'storage.presign'),
    is_global_scope: hasMinRank(user, 'faculty'),
  };
}
