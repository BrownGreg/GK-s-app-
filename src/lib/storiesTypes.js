// Types des Moments (stories), en JSDoc : le projet est en JS, sans TypeScript.
// Miroir de supabase/migrations/20261207000000_moments.sql.

/** @typedef {'uploading' | 'complete' | 'cancelled'} StoryBatchStatus */

/**
 * Un lot = un appui sur « Partager » (une seule notification par lot).
 * @typedef {Object} StoryBatch
 * @property {string} id              uuid généré côté client
 * @property {string} couple_id
 * @property {string} author_id
 * @property {number} expected_count  1 à 10
 * @property {StoryBatchStatus} status
 * @property {string} created_at      ISO 8601
 * @property {string | null} completed_at
 * @property {string | null} notified_at
 */

/**
 * @typedef {Object} StoryMoment
 * @property {string} id              uuid généré côté client
 * @property {string} couple_id
 * @property {string} author_id
 * @property {string | null} batch_id
 * @property {string} storage_path    {couple_id}/{author_id}/{id}.jpg
 * @property {number} width
 * @property {number} height
 * @property {string | null} caption  80 caractères au plus
 * @property {string} taken_at        ISO 8601
 * @property {string} posted_at       ISO 8601
 * @property {string} local_day       AAAA-MM-JJ, jour local de l'auteur·e
 * @property {number} position        ordre dans le lot (0 à 9)
 */

/**
 * @typedef {Object} StoryView
 * @property {string} moment_id
 * @property {string} viewer_id
 * @property {string} couple_id
 * @property {string} seen_at
 */

/**
 * @typedef {Object} StoryReaction
 * @property {string} moment_id
 * @property {string} user_id
 * @property {string} couple_id
 * @property {string} emoji
 * @property {string} updated_at
 */

/**
 * @typedef {Object} StoryReply
 * @property {string} id              uuid généré côté client
 * @property {string} moment_id
 * @property {string} author_id
 * @property {string} couple_id
 * @property {string} body            1 à 280 caractères
 * @property {string} created_at
 */

/** Limites partagées avec le serveur (SPEC §1, contraintes SQL). */
export const LIMITES_MOMENTS = Object.freeze({
  parLot: 10,
  actifsParPersonne: 30,
  legende: 80,
  mot: 280,
  dureeVisibleMs: 24 * 60 * 60 * 1000
})
