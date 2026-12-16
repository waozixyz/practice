# Changelog

## Unreleased

- Present the app in a concise product-first README and preserve technical details in linked documentation.

- Use Ziran's shared app-link protocol for discovery, provider operations and
  history edits. Remove the Habits package and its unused Lumi dependency;
  retain the installed v1 wire format and existing session records.
- Pin the complete SDK and Entity source graph, including the carousel API
  already used by Practices, for reproducible standalone builds.
