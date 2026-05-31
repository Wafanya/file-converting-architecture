import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export type JobStatus = 'pending' | 'in_progress' | 'done' | 'failed';

@Entity('conversion_jobs')
export class ConversionJob {
  @PrimaryColumn('uuid')
  id!: string;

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

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
