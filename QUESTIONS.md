# Open questions for you

Answer any time. I made a default choice for each one so work could continue, and each default is easy to change.

1. **PowerPoint files (.pptx).** Do you want to import and export .pptx files? Export could keep slides, shapes, text, images and Morph transitions, since PowerPoint stores Morph as a transition. Import would bring in PowerPoint decks with reasonable fidelity, but it's a large job.
   *Default for now:* I'm building neither, and using Powerprez's own `.pprez` format plus PDF export.

2. **Who can publish?** Publishing uses Vercel Blob storage on your account.
   - Optionally, a `PUBLISH_PASSWORD` environment variable makes publishing require a password, which stops strangers from filling your storage.
   - Links are public to anyone who has them, but they're unguessable.
   - *Default for now:* if the password variable is set, it's required; otherwise anyone can publish.

3. **Deploying.** The Vercel connector failed to connect in this session and the Vercel CLI isn't installed, so I haven't deployed.
   - When you're ready, either run `npm i -g vercel` and then `vercel` in the project folder, or import the repository in the Vercel dashboard.
   - Then add a Blob store under Storage → Create → Blob, which sets `BLOB_READ_WRITE_TOKEN`, and redeploy.
   - Or tell me once the connector works and I'll deploy it.

4. **Editing inside groups.** Should double-clicking a group let you edit one object inside it, as PowerPoint does?
   *Default for now:* you have to ungroup to edit an object inside a group.

5. **Exporting slide images (PNG).** Is this needed, for example for thumbnails or social posts?
   *Default for now:* PDF export only.

6. **Real-time collaboration and comments**, like Google Slides. This would need accounts and a backend.
   *Default for now:* out of scope.
