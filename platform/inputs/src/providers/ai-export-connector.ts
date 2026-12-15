import type { CapturedItem, InputConnector } from '../input-connector.js';
import { readChatExportDirectory, renderTranscriptMarkdown } from '../chat-transcripts/index.js';

export interface AiExportConnectorConfig {
  readonly exportDirectory: string;
}

/**
 * Captures exported Claude and ChatGPT conversations from a local folder. Reading the files is done
 * by the shared chat readers, so the vault tool and this connector parse exports the same way.
 */
export class AiExportConnector implements InputConnector {
  readonly capability = 'input.ai-export';

  constructor(private readonly config: AiExportConnectorConfig) {}

  async capture(): Promise<readonly CapturedItem[]> {
    const { transcripts } = await readChatExportDirectory(this.config.exportDirectory, {
      recursive: false,
    });
    return transcripts.map((transcript) => ({
      title: `AI Chat: ${transcript.title}`,
      body: renderTranscriptMarkdown(transcript),
      mimeType: 'text/markdown',
      sourceUrl: `file://${this.config.exportDirectory}#${transcript.id}`,
    }));
  }
}
