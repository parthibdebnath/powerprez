# Open questions for you

Answer any time. I made a default choice for each one so work could continue, and each default is easy to change.

1. **PowerPoint files (.pptx).** Do you want to import and export .pptx files? Export could keep slides, shapes, text, images and Morph transitions, since PowerPoint stores Morph as a transition. Import would bring in PowerPoint decks with reasonable fidelity, but it's a large job.
   *Default for now:* I'm building neither, and using Powerprez's own `.pprez` format plus PDF export.

2. **Who can publish?** Publishing uses Vercel Blob storage on your account.
   - A `PUBLISH_PASSWORD` environment variable (server-side only) is required to publish, which stops strangers from filling your storage.
   - Links are public to anyone who has them, but they're unguessable.
   - *Decided:* publishing is off until `PUBLISH_PASSWORD` is set (fails closed).

3. **Deploying.** The Vercel connector failed to connect in this session and the Vercel CLI isn't installed, so I haven't deployed.
   - When you're ready, either run `npm i -g vercel` and then `vercel` in the project folder, or import the repository in the Vercel dashboard.
   - Then add a Blob store under Storage → Create → Blob, which sets `BLOB_READ_WRITE_TOKEN`, and redeploy.
   - Or tell me once the connector works and I'll deploy it.

4. ~~**Editing inside groups.**~~ Done: double-click a group to edit what's inside it.

5. **Exporting slide images (PNG).** Is this needed, for example for thumbnails or social posts?
   *Default for now:* PDF export only.

6. **Real-time collaboration and comments**, like Google Slides. This would need accounts and a backend.
   *Default for now:* out of scope.

7. **Apple and Microsoft fonts.** Apple's fonts (SF Pro, New York, Helvetica Neue, Avenir…) and Microsoft's (Calibri, Cambria…) can't legally be bundled into a website. So those names render with open look-alikes that ship with the app, metric-compatible where one exists (Calibri→Carlito, Arial/Helvetica→Arimo, Times New Roman→Tinos, Georgia→Gelasio, Cambria→Caladea, Courier New/Menlo→Cousine). The font menu shows which font stands in.
   *Default for now:* the stand-in is used **everywhere, even on a Mac that has the real font**, so a deck lays out identically on every computer. Alternative: use the real font when installed. It looks more authentic on Macs, but line breaks can differ on school PCs.
