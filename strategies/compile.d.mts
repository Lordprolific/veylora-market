type Artifact={runtime:string,abi:unknown[],bytecode:string}
export function compileBaskets(): {preview:Artifact,basket:Artifact,factory:Artifact}
