# 08: Streaming file integrity verification (SHA-256, SHA-512, MD5, SHA-1)

**What to build:** Let users verify downloaded file integrity without loading multi-gigabyte files into RAM, supporting automatic verification against user-supplied hashes or server `Digest`/`Content-MD5` headers as well as on-demand hashing in the Inspector.

**Blocked by:** 02: Multi-connection segmented downloads, dynamic work-stealing & live segment inspector

**Status:** ready-for-agent

- [ ] Engine streams files asynchronously in chunks to compute SHA-256, SHA-512, MD5, and SHA-1 digests without blocking Tokio workers or spiking memory
- [ ] Providing an expected checksum (with algorithm auto-detected by digest length or selected manually) or receiving a standard server `Digest`/`Content-MD5` header automatically transitions a finished download through `Verifying` and persists `Verified` or `Mismatch` status
- [ ] Inspector displays checksum status (`Verified`, `Mismatch`, `Unverified`), lets users run on-demand hashing for any supported algorithm on completed files, paste an expected digest after download, and copy computed digests in one click
- [ ] Engine integration tests verify matching and mismatching hashes across all four algorithms, server `Digest`/`Content-MD5` auto-verification, and persistence of verification status
- [ ] Frontend tests verify entering an expected hash, viewing Verified/Mismatch states, and triggering on-demand verification in the Inspector
