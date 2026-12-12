import { defineAddonPage } from 'vsidian-addon-sdk'
import { name, publisher } from '../package.json'
import { waveDrom } from './wavedrom'

defineAddonPage(publisher + '.' + name, sdk => {
  const renderer = sdk.renderers?.register(waveDrom(sdk))
  if (renderer) sdk.onDispose(() => renderer.dispose())
})
