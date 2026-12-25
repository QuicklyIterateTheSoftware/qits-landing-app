import {
  addImageParams,
  freePlaceholder,
  imageLabel,
  imageRefusal,
  insertAt,
  pastedImages,
  replacePlaceholder,
  UPLOADING,
  uploadingPlaceholder,
} from './image-paste';

describe('image paste rules (qits-5210)', () => {
  const png = new File(['x'], 'shot.png', { type: 'image/png' });
  const text = new File(['x'], 'notes.txt', { type: 'text/plain' });

  it('takes the image files of a paste, from its files or else its items', () => {
    expect(pastedImages(null)).toEqual([]);
    expect(pastedImages({ files: [png, text], items: [] } as unknown as DataTransfer)).toEqual([
      png,
    ]);
    const items = [
      { kind: 'string', getAsFile: () => null },
      { kind: 'file', getAsFile: () => png },
    ];
    expect(pastedImages({ files: [], items } as unknown as DataTransfer)).toEqual([png]);
  });

  it('numbers a placeholder past those in the text and those in flight', () => {
    expect(uploadingPlaceholder(1)).toBe(UPLOADING);
    expect(freePlaceholder('', new Set())).toBe(UPLOADING);
    expect(freePlaceholder(UPLOADING, new Set())).toBe('![Uploading image 2…]()');
    expect(freePlaceholder('', new Set([UPLOADING, uploadingPlaceholder(2)]))).toBe(
      '![Uploading image 3…]()',
    );
  });

  it('inserts in place of the selection and puts the cursor after it', () => {
    expect(insertAt('abcdef', 2, 4, 'X')).toEqual({ text: 'abXef', cursor: 3 });
    expect(insertAt('ab', 9, 9, 'X')).toEqual({ text: 'abX', cursor: 3 });
  });

  it('replaces the placeholder and moves the positions after it', () => {
    const replaced = replacePlaceholder(`a ${UPLOADING} b`, UPLOADING, '![x](u)')!;
    expect(replaced.text).toBe('a ![x](u) b');
    expect(replaced.moved(1)).toBe(1);
    expect(replaced.moved(5)).toBe(9);
    const end = 2 + UPLOADING.length + 2;
    expect(replaced.moved(end)).toBe(end + '![x](u)'.length - UPLOADING.length);
    expect(replacePlaceholder('gone', UPLOADING, '![x](u)')).toBeUndefined();
  });

  it('labels an image by its file name, on one line', () => {
    expect(imageLabel({ name: ' my\nshot.png ' })).toBe('my shot.png');
    expect(imageLabel({ name: '' })).toBeUndefined();
    expect(addImageParams('qits', 'AA==')).toEqual({
      path: { projectId: 'qits' },
      body: { dataBase64: 'AA==' },
    });
  });

  it('says an unreachable service when nothing answered', () => {
    expect(imageRefusal(new Error('boom'))).toBe(
      'The image was not attached: the service is unreachable.',
    );
  });
});
