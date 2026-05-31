import { Injectable, Logger } from '@nestjs/common';
import { readFile, writeFile } from 'fs/promises';
import { basename } from 'path';

interface CloudConvertTask {
  id: string;
  name: string;
  status: string;
  operation: string;
  result?: {
    form?: {
      url: string;
      parameters: Record<string, string>;
    };
    files?: Array<{ url: string; filename?: string }>;
  };
}

interface CloudConvertJob {
  id: string;
  status: string;
  tasks: CloudConvertTask[];
}

@Injectable()
export class CloudConvertService {
  private readonly logger = new Logger(CloudConvertService.name);
  private readonly apiBase = 'https://api.cloudconvert.com/v2';

  isMockMode(): boolean {
    const flag = process.env.CLOUDCONVERT_MOCK?.toLowerCase();
    return flag === 'true' || flag === '1' || flag === 'yes';
  }

  async convertFile(
    inputPath: string,
    targetFormat: string,
    outputPath: string,
  ): Promise<string> {
    if (this.isMockMode()) {
      return this.convertFileMock(inputPath, outputPath);
    }

    const apiKey = process.env.CLOUDCONVERT_API_KEY;
    if (!apiKey || apiKey === 'your_api_key_here') {
      throw new Error('CloudConvert API key is not configured');
    }

    const maxRetries = Number(process.env.CLOUDCONVERT_MAX_RETRIES ?? 3);
    let lastError: Error | undefined;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        return await this.convertFileOnce(apiKey, inputPath, targetFormat, outputPath);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        this.logger.warn(
          `CloudConvert attempt ${attempt}/${maxRetries} failed: ${lastError.message}`,
        );
        if (attempt < maxRetries) {
          await this.sleep(1000 * attempt);
        }
      }
    }

    throw lastError ?? new Error('CloudConvert conversion failed');
  }

  private async convertFileOnce(
    apiKey: string,
    inputPath: string,
    targetFormat: string,
    outputPath: string,
  ): Promise<string> {
    const sourceFormat = this.inferSourceFormat(inputPath);
    const job = await this.createCloudConvertJob(apiKey, targetFormat, sourceFormat);
    const importTask = job.tasks.find((task) => task.operation === 'import/upload');
    if (!importTask) {
      throw new Error('CloudConvert import task was not created');
    }

    const uploadTask = await this.waitForUploadForm(apiKey, importTask.id);
    await this.uploadFile(uploadTask, inputPath);

    const finishedJob = await this.waitForJob(apiKey, job.id);
    const exportTask = finishedJob.tasks.find((task) => task.operation === 'export/url');
    const fileUrl = exportTask?.result?.files?.[0]?.url;
    if (!fileUrl) {
      throw new Error('CloudConvert export URL was not returned');
    }

    const fileBuffer = await this.downloadFile(fileUrl);
    await writeFile(outputPath, fileBuffer);
    this.logger.log(`Saved converted file to ${outputPath}`);
    return job.id;
  }

  /** Simulates CloudConvert without API calls — no credits used. */
  private async convertFileMock(
    inputPath: string,
    outputPath: string,
  ): Promise<string> {
    this.logger.warn(
      'CLOUDCONVERT_MOCK=true — fake conversion, CloudConvert API not called',
    );
    await this.sleep(2500);
    const input = await readFile(inputPath);
    await writeFile(outputPath, input);
    this.logger.log(`Mock result saved to ${outputPath}`);
    return `mock-cc-${Date.now()}`;
  }

  private async createCloudConvertJob(
    apiKey: string,
    targetFormat: string,
    sourceFormat?: string,
  ): Promise<CloudConvertJob> {
    const convertTask: Record<string, string> = {
      operation: 'convert',
      input: 'import-file',
      output_format: targetFormat,
    };
    if (sourceFormat) {
      convertTask.input_format = sourceFormat;
    }

    const response = await fetch(`${this.apiBase}/jobs`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        tasks: {
          'import-file': { operation: 'import/upload' },
          convert: convertTask,
          'export-file': {
            operation: 'export/url',
            input: 'convert',
          },
        },
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      if (body.includes('UNAUTHENTICATED')) {
        throw new Error(
          'CloudConvert API key rejected (UNAUTHENTICATED). ' +
            'Generate a new key at https://cloudconvert.com/dashboard/api/v2/keys ' +
            'or set CLOUDCONVERT_MOCK=true in .env for local demo without credits.',
        );
      }
      throw new Error(`CloudConvert job creation failed: ${body}`);
    }

    const payload = (await response.json()) as { data: CloudConvertJob };
    return payload.data;
  }

  private async waitForUploadForm(
    apiKey: string,
    taskId: string,
  ): Promise<CloudConvertTask> {
    for (let attempt = 0; attempt < 30; attempt++) {
      const task = await this.getTask(apiKey, taskId);
      if (task.result?.form?.url) {
        return task;
      }
      await this.sleep(1000);
    }
    throw new Error('CloudConvert upload form was not ready');
  }

  private async uploadFile(task: CloudConvertTask, inputPath: string): Promise<void> {
    const form = task.result?.form;
    if (!form) {
      throw new Error('CloudConvert upload form is missing');
    }

    const fileBuffer = await readFile(inputPath);
    const body = new FormData();
    for (const [key, value] of Object.entries(form.parameters)) {
      body.append(key, value);
    }
    body.append('file', new Blob([fileBuffer]), basename(inputPath));

    const response = await fetch(form.url, {
      method: 'POST',
      body,
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`CloudConvert upload failed: ${text}`);
    }
  }

  private async waitForJob(apiKey: string, jobId: string): Promise<CloudConvertJob> {
    for (let attempt = 0; attempt < 120; attempt++) {
      const job = await this.getJob(apiKey, jobId);
      if (job.status === 'finished') {
        return job;
      }
      if (job.status === 'error') {
        throw new Error('CloudConvert conversion failed');
      }
      await this.sleep(3000);
    }
    throw new Error('CloudConvert conversion timed out');
  }

  private async getJob(apiKey: string, jobId: string): Promise<CloudConvertJob> {
    const response = await fetch(`${this.apiBase}/jobs/${jobId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) {
      throw new Error(`CloudConvert job fetch failed with ${response.status}`);
    }
    const payload = (await response.json()) as { data: CloudConvertJob };
    return payload.data;
  }

  private async getTask(apiKey: string, taskId: string): Promise<CloudConvertTask> {
    const response = await fetch(`${this.apiBase}/tasks/${taskId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) {
      throw new Error(`CloudConvert task fetch failed with ${response.status}`);
    }
    const payload = (await response.json()) as { data: CloudConvertTask };
    return payload.data;
  }

  private async downloadFile(url: string): Promise<Buffer> {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`CloudConvert result download failed with ${response.status}`);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  private inferSourceFormat(inputPath: string): string {
    const ext = basename(inputPath).split('.').pop()?.toLowerCase();
    return ext || 'bin';
  }

  private sleep(ms: number) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
