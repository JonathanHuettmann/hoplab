# Release

## Every release

1. All checks of `main` are green. Start the workflow "HopLab" once by hand: it also tests macOS, Windows, all sensors, the packages and both installers.
2. Bring the results and dates in `README.md` up to date.
3. `git tag v0.1.0 && git push origin v0.1.0`. The workflow "Release" builds the simulator for macOS, Windows and Linux on ARM, flies with it, builds all packages and creates a **draft**, marked as a preview.
4. Read the draft on GitHub, try one package, publish. From then on `install.sh` and `install.ps1` install this version. The workflow "Installed" starts by itself and tries both on fresh computers.
5. Homebrew: copy `hoplab.rb` from the artifact `homebrew-and-winget` into `Formula/` of the repository `JonathanHuettmann/homebrew-tap`. Then `brew install JonathanHuettmann/tap/hoplab` works.
6. winget: send the three files as a pull request to `microsoft/winget-pkgs`. Microsoft checks every version.

Try the packages without a release: `goreleaser release --snapshot --clean --skip=publish`, then

```bash
HOPLAB_VERSION=<version in the file names> HOPLAB_DOWNLOAD=file://$PWD/dist ./install.sh
```

The packages are not signed. macOS and Windows warn about programs that were downloaded with a browser, not after the installers above.

## Going public

Once. Everything that has been public for a moment has to be treated as public forever.

- [ ] Name confirmed. "HopLab" stays the working title for now. A web search found no active trademark, only an expired one in the USA and an inactive one in Canada, plus a US software company called "Hop Labs". The usual domains are taken. Still to do by hand: DPMAregister (Germany, EU, international) in classes 9, 28 and 42
- [x] Commit history stays, the e-mail address of the author may be public
- [x] The old thrust curve without a clear licence (`parts/e20`) is gone from the history
- [x] Licences confirmed, see `README.md`
- [ ] Results of the first real sensor board and the first printed deck in the documents
- [ ] In the settings of the repository: private vulnerability reporting on, `main` protected, Discussions on if somebody answers there
- [x] Repository public, in a fresh repository without leftovers of the old history
- [x] First release published (v0.1.0, preview), the install commands tried on fresh computers
- [ ] For a DOI: switch the repository on in Zenodo **before** the first release. Add the DOI to `CITATION.cff`

## Website

The website in `site` is online at https://hoplab.space, hosted on Railway. After a change run `railway up` in `site`. Still to do: submit `sitemap.xml` in the search consoles.
