import { resolve } from 'node:path'
import config from '../../../www/demo/vite.config.mjs'
const dir = import.meta.dirname
const api = {
  name: 'launch-story',
  enforce: 'pre',
  transform(source, id) {
    if (id.endsWith('/www/demo/main.tsx'))
      return 'import "' + resolve(dir, 'studio-north.tsx') + '";\n' + source
    if (id.endsWith('/www/demo/launch.ts'))
      return source
        .replace(
          'encodePixelAvatar(avatar(color))',
          "encodePixelAvatar(name==='Pip'?{...avatar('mint'),seed:'pip-v2',shape:'round',color:'sky',accessory:'antenna',face:'sparkle',animation:'bounce',blush:true,outline:true}:avatar(color))",
        )
        .replace(
          'We launch tomorrow at 9. Clean up the waitlist, draft the invite and fix mobile signup. Hold the email until I approve.',
          '@Milo, fix mobile signup, clean up the waitlist and prepare the launch email. Don’t send anything until I approve.',
        )
        .replace('Preparing tomorrow’s launch', 'Preparing today’s launch')
        .replace('For tomorrow’s launch', 'For today’s launch')
        .replace(
          'installFixtures()',
          `chatMethods.agentGetSessionConfig = async () => ({ status:'ready',options:[
      {kind:'model',id:'model',name:'Model',currentValue:'gpt-5.4',options:[{value:'gpt-5.4',name:'GPT-5.4'}]},
      {kind:'effort',id:'effort',name:'Effort',currentValue:'high',options:[{value:'high',name:'High'},{value:'medium',name:'Medium'}]}
   ]})
   installFixtures()`,
        )
        .replace(
          'Pip removed 18 duplicates from the export. Nori’s draft for **1,240 people** is ready for review.',
          'Pip removed 18 duplicates. Nori’s draft for **1,240 people** is ready.',
        )
        .replace(
          '**Mobile signup passed all three checks.** Here’s the recording. The email is still on hold. Should I open a pull request?',
          '**Mobile signup passed all three checks.** The email is still on hold.',
        )
        .replace(
          'I’ll have Pip check the list in the browser and Nori write the invite. I’ll open a Code Task in **launch-web** for the signup fix.',
          'Pip will check the list. Nori will draft the email. I’ll open a Code Task in **launch-web**. Nothing goes out until you approve.',
        )
        .replace(
          "scene === 'results'\n          ? [...history, ...results]",
          "scene === 'results'\n          ? results",
        )
        .replace(' : history\n', ' : history.slice(-2)\n')
        .replace(
          ' : []\n    const chat:',
          " : [post(3, '**You’re in! Welcome to Studio North**\\n\\nYour workspace is ready. Pick a template to start your first project.',nori)]\n    const chat:",
        )
  },
}
config.plugins.unshift(api)
config.resolve.alias['lucide-react'] = resolve('node_modules/lucide-react')
config.build = {
  ...config.build,
  outDir: resolve(dir, '../../build/we-final/snapshot/app'),
  reportCompressedSize: false,
}
config.esbuild = { jsx: 'automatic' }
export default config
