// Fonts for the tests: the Noto Sans that ships with Pageloom.
import { createMemoryResources } from '@pageloom/engine';

const assets = `${import.meta.dir}/../../../assets/fonts`;

export const resources = await createMemoryResources([
  {
    id: 'latin',
    family: 'Noto Sans',
    weight: 400,
    style: 'normal',
    scripts: ['Latn'],
    data: await Bun.file(`${assets}/NotoSans-Regular.ttf`).bytes(),
  },
]);
