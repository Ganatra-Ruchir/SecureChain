// Research-only binary probability calibration. Fit on validation only.
const EPS=1e-12, TEMPERATURES=[0.25,0.5,0.75,1,1.25,1.5,2,3,4];
function checked(labels,scores){
  if(!Array.isArray(labels)||!Array.isArray(scores)||labels.length!==scores.length||
    labels.length<2||labels.length>1000000||!labels.every(y=>y===0||y===1)||
    !scores.every(p=>typeof p==="number"&&Number.isFinite(p)&&p>=0&&p<=1))
    throw Error("Invalid binary probability inputs");
}
export function scaleProbability(p,temperature){
  if(typeof p!=="number"||!Number.isFinite(p)||p<0||p>1||!Number.isFinite(temperature)||temperature<=0)
    throw Error("Invalid temperature or probability");
  const q=Math.min(1-EPS,Math.max(EPS,p)),z=Math.log(q/(1-q))/temperature;
  return z>=0?1/(1+Math.exp(-z)):Math.exp(z)/(1+Math.exp(z));
}
export function calibrationMetrics(labels,scores,bins=10){
  checked(labels,scores);
  if(!Number.isSafeInteger(bins)||bins<2||bins>50)throw Error("Invalid bin count");
  const cells=Array.from({length:bins},()=>({count:0,predicted:0,positive:0}));
  let brier=0,nll=0;
  for(let i=0;i<labels.length;i++){
    const y=labels[i],p=scores[i],q=Math.min(1-EPS,Math.max(EPS,p)),cell=cells[Math.min(bins-1,Math.floor(p*bins))];
    brier+=(p-y)**2;nll-=y*Math.log(q)+(1-y)*Math.log1p(-q);
    cell.count++;cell.predicted+=p;cell.positive+=y;
  }
  const reliability=cells.map((c,i)=>({lower:i/bins,upper:(i+1)/bins,count:c.count,
    meanPrediction:c.count?c.predicted/c.count:null,observedRate:c.count?c.positive/c.count:null}));
  const ece=reliability.reduce((sum,c)=>sum+(c.count?c.count*Math.abs(c.meanPrediction-c.observedRate):0),0)/labels.length;
  return {rows:labels.length,brier:brier/labels.length,negativeLogLikelihood:nll/labels.length,expectedCalibrationError:ece,reliability};
}
export function fitTemperature(validationLabels,validationScores){
  checked(validationLabels,validationScores);
  if(!validationLabels.includes(0)||!validationLabels.includes(1))throw Error("Calibration requires both labels");
  const before=calibrationMetrics(validationLabels,validationScores);
  let temperature=1,best=before.negativeLogLikelihood;
  for(const t of TEMPERATURES){
    const loss=calibrationMetrics(validationLabels,validationScores.map(p=>scaleProbability(p,t))).negativeLogLikelihood;
    if(loss<best-1e-12){temperature=t;best=loss;}
  }
  return {temperature,fitSplit:"validation_only",selectionMetric:"negative_log_likelihood",validationBefore:before,
    validationAfter:calibrationMetrics(validationLabels,validationScores.map(p=>scaleProbability(p,temperature)))};
}
export function assessCalibration(validationLabels,validationScores,testLabels,testScores){
  const fit=fitTemperature(validationLabels,validationScores);
  return {...fit,testBefore:calibrationMetrics(testLabels,testScores),
    testAfter:calibrationMetrics(testLabels,testScores.map(p=>scaleProbability(p,fit.temperature))),
    warning:"Retrospective probability calibration only; not an externally validated incident probability."};
}
