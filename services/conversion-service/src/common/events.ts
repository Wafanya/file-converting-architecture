export const JOB_CREATED_CHANNEL = 'job.created';
export const JOB_UPDATED_CHANNEL = 'job.updated';

export interface JobCreatedEvent {
  event: 'job.created';
  jobId: string;
  inputPath: string;
  targetFormat: string;
  sourceFormat: string;
  originalFileName: string;
}

export interface JobUpdatedEvent {
  event: 'job.updated';
  jobId: string;
  status: 'pending' | 'in_progress' | 'done' | 'failed';
  downloadUrl?: string;
  error?: string;
}
