export const JOB_UPDATED_CHANNEL = 'job.updated';

export interface JobUpdatedEvent {
  event: 'job.updated';
  jobId: string;
  status: 'queued' | 'in_progress' | 'done' | 'failed';
  downloadUrl?: string;
  error?: string;
}
