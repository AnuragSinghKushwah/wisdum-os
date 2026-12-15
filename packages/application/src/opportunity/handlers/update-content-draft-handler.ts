import { ContentBody, ContentDraftId, ContentTitle } from '@wisdum/domain';
import type { ContentDraftRepository } from '@wisdum/domain';
import type { Clock } from '@wisdum/domain';
import type { CommandHandler } from '../../shared/messages.js';
import { NotFoundError } from '../../shared/errors.js';
import { SecretGuard } from '../../shared/secret-guard.js';

import type { UpdateContentDraftCommand } from '../commands/update-content-draft-command.js';

/** Saves the author's edit to a draft. Text holding a credential is refused (ADR 0026). */
export class UpdateContentDraftHandler implements CommandHandler<UpdateContentDraftCommand> {
  constructor(
    private readonly drafts: ContentDraftRepository,
    private readonly clock: Clock,
    private readonly secrets: SecretGuard = new SecretGuard(),
  ) {}

  async execute(command: UpdateContentDraftCommand): Promise<void> {
    this.secrets.ensureNoSecrets([
      { name: 'title', text: command.title },
      { name: 'body', text: command.body },
    ]);
    const found = await this.drafts.findById(ContentDraftId.create(command.draftId));
    if (!found.some || found.value.tenantId !== command.tenantId) {
      throw new NotFoundError('Content draft not found', { draftId: command.draftId });
    }
    found.value.updateContent(
      ContentTitle.create(command.title),
      ContentBody.create(command.body),
      this.clock,
    );
    await this.drafts.save(found.value);
  }
}
