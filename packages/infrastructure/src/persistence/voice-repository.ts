import type { VoiceProfile, VoiceProfileId, VoiceProfileRepository } from '@wisdum/domain';
import type { Option, TenantId, UUID } from '@wisdum/types';
import { none, some } from '@wisdum/types';
import { InMemoryRepository } from './in-memory-repository.js';

export class InMemoryVoiceProfileRepository
  extends InMemoryRepository<VoiceProfileId, VoiceProfile>
  implements VoiceProfileRepository
{
  findByAuthor(tenantId: TenantId, userId: UUID): Promise<Option<VoiceProfile>> {
    const found = this.values().find(
      (profile) => profile.tenantId === tenantId && profile.userId === userId,
    );
    return Promise.resolve(found === undefined ? none : some(found));
  }

  findAll(tenantId: TenantId): Promise<readonly VoiceProfile[]> {
    return Promise.resolve(this.values().filter((profile) => profile.tenantId === tenantId));
  }
}
