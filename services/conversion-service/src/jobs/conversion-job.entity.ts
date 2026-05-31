import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export type JobStatus = 'queued' | 'in_progress' | 'done' | 'failed';

@Entity('conversion_jobs')
export class ConversionJob {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', default: 'anonymous' })
  userId!: string;

  @Column()
  originalFileName!: string;

  @Column()
  sourceFormat!: string;

  @Column()
  targetFormat!: string;

  @Column({ type: 'varchar', length: 32 })
  status!: JobStatus;

  @Column({ nullable: true })
  cloudConvertJobId?: string;

  @Column({ nullable: true })
  inputFilePath?: string;

  @Column({ nullable: true })
  resultFileUrl?: string;

  @Column({ nullable: true })
  error?: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata?: Record<string, unknown>;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
