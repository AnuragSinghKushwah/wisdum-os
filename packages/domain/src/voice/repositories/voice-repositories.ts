import type { Option, TenantId, UUID } from '@wisdum/types';
import type { Repository } from '../../shared/index.js';
import type { VoiceProfile } from '../entities/voice-profile.js';
import type { VoiceProfileId } from '../value-objects/voice-ids.js';

/**
 * Persistence port of the voice bounded context. Interface only;
 * implementations live outside the domain (ADR 0007).
 */
export interface VoiceProfileRepository extends Repository<VoiceProfile> {
  findById(id: VoiceProfileId): Promise<Option<VoiceProfile>>;
  /** One profile per author per tenant. */
  findByAuthor(tenantId: TenantId, userId: UUID): Promise<Option<VoiceProfile>>;
  findAll(tenantId: TenantId): Promise<readonly VoiceProfile[]>;
  /** Saves the profile and its samples together. */
  save(profile: VoiceProfile): Promise<void>;
  delete(profile: VoiceProfile): Promise<void>;
}
