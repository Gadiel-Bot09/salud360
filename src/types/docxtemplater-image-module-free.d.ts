declare module 'docxtemplater-image-module-free' {
  interface ImageModuleOptions {
    centered?: boolean
    fileType?: string
    getImage: (tagValue: any, tagName: string) => Buffer | Promise<Buffer>
    getSize: (img: any, tagValue: any, tagName: string) => [number, number] | Promise<[number, number]>
  }
  export default class ImageModule {
    constructor(options: ImageModuleOptions)
  }
}
