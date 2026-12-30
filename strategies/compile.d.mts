type Artifact={runtime:string,abi:unknown[],bytecode:string}
export function compileBaskets(): {pricing:Artifact,preview:Artifact,basket:Artifact,factory:Artifact}
