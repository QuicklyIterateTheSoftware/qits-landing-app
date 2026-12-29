import { QitsApiError } from '@qits/angular';
import { ADD_WORK_ATTACHMENT, DELETE_WORK_ATTACHMENT } from './work-attachments.operations';
import {
  addAttachmentParams,
  attachmentContentUrl,
  attachmentRefusal,
  attachmentSize,
  deleteAttachmentParams,
  isRasterImage,
  MAX_ATTACHMENT_BYTES,
  readFileAsBase64,
  validateAttachmentFile,
} from './work-attachments';

describe('work-attachments helpers', () => {
  it('recognises sniffed raster image MIME types and rejects HTML/SVG/other types', () => {
    expect(isRasterImage('image/png')).toBe(true);
    expect(isRasterImage('image/jpeg')).toBe(true);
    expect(isRasterImage('image/gif')).toBe(true);
    expect(isRasterImage('image/webp')).toBe(true);
    expect(isRasterImage('IMAGE/PNG; charset=binary')).toBe(true);

    expect(isRasterImage('image/svg+xml')).toBe(false);
    expect(isRasterImage('text/html')).toBe(false);
    expect(isRasterImage('application/json')).toBe(false);
    expect(isRasterImage('')).toBe(false);
    expect(isRasterImage(undefined)).toBe(false);
  });

  it('formats sizes as human-readable binary units', () => {
    expect(attachmentSize(512)).toBe('512 B');
    expect(attachmentSize(86_118)).toBe('84.1 KiB');
    expect(attachmentSize(2_411_725)).toBe('2.3 MiB');
  });

  it('resolves attachment content URLs against the projects API origin', () => {
    expect(
      attachmentContentUrl('https://projects.test/', {
        path: '/projects/api/work/qits-1/attachments/a1/content',
        url: 'https://other.test/projects/api/work/qits-1/attachments/a1/content',
      }),
    ).toBe('https://projects.test/projects/api/work/qits-1/attachments/a1/content');

    expect(
      attachmentContentUrl('https://projects.test', {
        path: '',
        url: 'https://projects.test/projects/api/work/qits-1/attachments/a1/content',
      }),
    ).toBe('https://projects.test/projects/api/work/qits-1/attachments/a1/content');
  });

  it('rejects empty files and files larger than 10 MiB', () => {
    expect(validateAttachmentFile({ name: 'empty.txt', size: 0 })).toContain('empty');
    expect(validateAttachmentFile({ name: 'ok.png', size: MAX_ATTACHMENT_BYTES })).toBeNull();
    expect(validateAttachmentFile({ name: 'huge.zip', size: MAX_ATTACHMENT_BYTES + 1 })).toContain(
      '10 MiB',
    );
  });

  it('builds add and delete params cleanly', () => {
    expect(addAttachmentParams('qits-5882', 'shot.png', 'AAAA', 'image/png')).toEqual({
      path: { qualifiedId: 'qits-5882' },
      body: { filename: 'shot.png', mimeType: 'image/png', dataBase64: 'AAAA' },
    });
    expect(addAttachmentParams('qits-5882', 'notes.bin', 'AAAA')).toEqual({
      path: { qualifiedId: 'qits-5882' },
      body: { filename: 'notes.bin', dataBase64: 'AAAA' },
    });
    expect(deleteAttachmentParams('qits-5882', 'att-1')).toEqual({
      path: { qualifiedId: 'qits-5882', attachmentId: 'att-1' },
    });
  });

  it('reads a Blob as raw base64 without the data URL prefix', async () => {
    const blob = new Blob(['<html><body>hi</body></html>'], { type: 'text/html' });
    expect(await readFileAsBase64(blob)).toBe('PGh0bWw+PGJvZHk+aGk8L2JvZHk+PC9odG1sPg==');
  });

  it('formats refusals with the service message when present', () => {
    const apiErr = new QitsApiError(
      413,
      { message: 'attachment exceeds 10 MiB' },
      ADD_WORK_ATTACHMENT,
    );
    expect(attachmentRefusal('upload', apiErr)).toBe(
      'Could not attach the file: attachment exceeds 10 MiB',
    );
    expect(attachmentRefusal('delete', new QitsApiError(403, {}, DELETE_WORK_ATTACHMENT))).toBe(
      'Could not delete the attachment: the service answered 403.',
    );
    expect(attachmentRefusal('download', new Error('network down'))).toBe(
      'Could not download the attachment: network down',
    );
  });
});
