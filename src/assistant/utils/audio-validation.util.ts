import { BadRequestException } from '@nestjs/common';

export const MIN_AUDIO_BYTES = 16;
export const MAX_AUDIO_BYTES = 4_000_000;

export interface UploadedAudioFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

export function validateAudioFile(file: UploadedAudioFile | undefined): {
  mimeType: string;
  filename: string;
} {
  if (!file || !file.buffer) {
    throw new BadRequestException('Debe adjuntar un archivo de audio en el campo "file"');
  }

  const byteLength = file.buffer.length;
  if (byteLength < MIN_AUDIO_BYTES || byteLength > MAX_AUDIO_BYTES) {
    throw new BadRequestException(
      `El archivo de audio debe pesar entre ${MIN_AUDIO_BYTES} bytes y ${MAX_AUDIO_BYTES} bytes (4 MB)`,
    );
  }

  const isWebm =
    file.buffer[0] === 0x1a &&
    file.buffer[1] === 0x45 &&
    file.buffer[2] === 0xdf &&
    file.buffer[3] === 0xa3;

  const isMp4 =
    file.buffer.length >= 8 &&
    file.buffer.subarray(4, 8).toString('ascii') === 'ftyp';

  if (!isWebm && !isMp4) {
    throw new BadRequestException(
      'Formato de audio inválido. Solo se aceptan archivos WebM o MP4 válidos.',
    );
  }

  return {
    mimeType: isWebm ? 'audio/webm' : 'audio/mp4',
    filename: isWebm ? 'audio.webm' : 'audio.mp4',
  };
}
