import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PatchProfileBody } from '@pathpilot/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../auth/auth.types';
import { UuidPipe, ZodPipe } from '../common/zod.pipe';
import { ProfilesService } from './profiles.service';
import { Throttle } from '../security/rate-limit.decorator';

const TextBody = z.object({ text: z.string().optional() }).passthrough();

@Controller('profiles')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  /** multipart `file` (PDF/DOCX/TXT, max 5 MB) or a JSON / form field `text`. */
  @Post()
  @Throttle('upload', 10)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  create(@CurrentUser() u: AuthUser, @UploadedFile() file: Express.Multer.File | undefined, @Body(new ZodPipe(TextBody)) body: z.infer<typeof TextBody>) {
    return this.profiles.create(u.id, { file: file ? { buffer: file.buffer, originalname: file.originalname } : undefined, text: body.text });
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', new UuidPipe()) id: string) {
    return this.profiles.get(u.id, id);
  }

  @Patch(':id')
  patch(@CurrentUser() u: AuthUser, @Param('id', new UuidPipe()) id: string, @Body(new ZodPipe(PatchProfileBody)) body: z.infer<typeof PatchProfileBody>) {
    return this.profiles.patch(u.id, id, body);
  }

  @Get(':id/gaps')
  gaps(@CurrentUser() u: AuthUser, @Param('id', new UuidPipe()) id: string, @Query('role') role?: string) {
    if (!role) throw new BadRequestException('Query parameter "role" is required');
    return this.profiles.gapPreview(u.id, id, role);
  }
}
