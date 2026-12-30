'use strict';
const path=require('node:path'),sea=require('node:sea');
const {spawn}=require('node:child_process');
const {materialize}=require('./host');

function launch(){
  const file=sea.isSea()?materialize('Writer',['ARK-Writer.exe']):require('../tools/writer').compile();
  return spawn(file,[],{windowsHide:true,cwd:path.dirname(file),stdio:['pipe','pipe','ignore']});
}
module.exports={launch};
