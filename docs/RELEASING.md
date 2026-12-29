# Releasing Earth Dispatch

Every published version gets an annotated Git tag in the form
`vMAJOR.MINOR.PATCH`. Tag major releases for breaking changes, minor releases for
backward-compatible features, and patch releases for backward-compatible fixes.
Internal iterations can remain ordinary commits. Never move a published tag;
create a new version if an existing release needs a correction.

1. Update the version and changelog, regenerate `Preview.html` with
   `python -m tooling.offline`, then commit the changes. From a clean,
   full clone on a named branch, run
   `python -m tooling.release ../earth-dispatch.zip --verify`.
   The command stages a candidate beside the destination, tests a clean
   extraction and checks the bundled Git history before replacing the ZIP.
   A failed build or check leaves any previous ZIP in place. Install Node.js
   to include the frontend suite during verification.
2. Create an annotated tag on the verified release commit (for example,
   `git tag -a v1.5.0 -m "Earth Dispatch v1.5.0"`).
3. Push `main` and the explicit tag, then publish a GitHub Release against that
   existing tag. Include the portable archive so users can open `Preview.html`
   without installing tools.

Git tags `v1.0.0` through `v1.4.0` point to the original release commits. The
earlier milestone commits are preserved in Git without separate release tags.
