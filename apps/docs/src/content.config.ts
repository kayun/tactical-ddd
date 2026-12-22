import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        /**
         * On the page of a decision record: the file name of the record in
         * packages/nx/adr. The page title then ends in a tag with the record's
         * id that links to that file (src/components/PageTitle.astro).
         */
        record: z
          .string()
          .regex(/^TD-\d{4}-[a-z0-9-]+\.md$/)
          .optional(),
      }),
    }),
  }),
};
