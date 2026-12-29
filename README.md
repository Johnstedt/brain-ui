# brain-ui

A small web app for todos kept as Markdown in private GitHub repos. It reads
and writes `todo.md`, and shows `responsibilities.md`, straight through
GitHub's API. There is no server. **This repo is public: never put notes or keys in it.**

## Set up a device

1. Open the app and add it to your home screen. On an iPhone, do this first and
   connect from the home-screen app, because it may not share data with Safari.
2. Under Settings, connect a repo with a
   [fine-grained key](https://github.com/settings/personal-access-tokens/new)
   limited to that one repo, with Contents: Read and write.

You can connect several repos. Tasks are shown together, but each is saved only
in its own repo, and the app never copies between them.

## Good to know

- Keys are stored in the browser's local storage. Anyone with the unlocked
  device can use them. If you lose a device, delete its key on GitHub.
- Other GitHub Pages sites under the same account share that storage, so host
  only code you trust there.
- It needs a connection, sends no reminders, and works only with github.com.

## Todo format

`- [ ] Task text | due: YYYY-MM-DD | area: name | for: who it was promised to`

## Develop

Plain HTML, CSS and JavaScript, with no build step. `npm test` runs the tests;
`python3 -m http.server` serves it locally.
