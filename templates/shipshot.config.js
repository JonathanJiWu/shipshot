// What each project's shot shows, and where the shots go.
// Reference: https://github.com/JonathanJiWu/shipshot#configuration

/** @type {import('shipshot').Config} */
export default {
  // Finished shots, one per project: <out>/<project>.webp
  out: 'shots',
  // Source screenshots, a folder per project. Commit them, so a shot can be re-framed later.
  sources: 'shots/sources',
  // Each project's write-up, for /refresh-projects. {id} is the project's key below.
  content: 'src/content/projects/{id}.md',
  // Your GitHub account, for `shipshot new`, and repos it shouldn't suggest (* matches anything).
  owner: 'your-github-name',
  ignore: ['your-github-name/dotfiles'],
  // night | slate | paper, or your own: { background, dots, glow, glowAt, chrome }
  theme: 'slate',

  projects: {
    // A web app: a page on a laptop, and the same app on a phone.
    'my-app': {
      title: 'My App',
      repo: 'your-github-name/my-app',
      url: 'https://my-app.example.com/',
      layout: 'browser-phone',
      shots: {
        home: { path: '/', viewport: [1280, 800] },
        phone: { path: '/', device: 'iPhone 15' },
      },
    },

    // A game or desktop app: a screenshot you took yourself, in an app window.
    'my-game': {
      repo: 'your-github-name/my-game',
      layout: 'window',
      shots: {
        play: { file: 'shots/sources/my-game/play.png', title: 'My Game' },
      },
      notes: 'The screenshot is taken by hand from a release build.',
    },

    // No shots: no shot to take, but its repository is still checked.
    'my-library': { repo: 'your-github-name/my-library' },
  },
};
