import { Controller, Get, Param } from '@nestjs/common';
import { getTargetsForSource, listAllFormats } from './supported-formats';

/** Public — no JWT required (format picker for demo / docs). */
@Controller('conversions')
export class FormatsController {
  @Get('formats')
  getAllFormats() {
    return listAllFormats();
  }

  @Get('formats/:source')
  getFormatsForSource(@Param('source') source: string) {
    return {
      sourceFormat: source.toLowerCase(),
      targets: getTargetsForSource(source),
      pricingNote:
        '1 CloudConvert Job ≈ 1 credit (~$0.008+). PDF→txt/html — найлегші convert tasks.',
      docs: 'https://cloudconvert.com/apis/file-conversion',
    };
  }
}
