/* Steady process through PSA + furnace NCV balance. Measurements are immutable.
   Composition is fixed during a fit. Only measured rates with declared independent
   standard uncertainties are adjusted. Never infer an unmeasured stream. */
(function(H){
  "use strict";
  var num=H.number, elements=["C","H","O","N"], names=["Carbon","Hydrogen","Oxygen","Nitrogen","Other mass","Heat"];
  var species={CH4:[1,4,0,0],C2H6:[2,6,0,0],C3H8:[3,8,0,0],C3H6:[3,6,0,0],iC4H10:[4,10,0,0],nC4H10:[4,10,0,0],
    iC5H12:[5,12,0,0],nC5H12:[5,12,0,0],H2:[0,2,0,0],CO:[1,0,1,0],CO2:[1,0,2,0],N2:[0,0,0,2]};
  var atomic=[12.011,1.008,15.999,14.007];
  function gas(comp){
    var m=[0,0,0,0],total=0;
    if(!comp || !Object.keys(species).every(function(k){
      var x=comp[k]==null ? 0 : comp[k];if(!num(x) || x<0 || x>100) return false;
      total+=x;
      species[k].forEach(function(a,i){m[i]+=x*a*atomic[i];});
      return true;
    }) || Math.abs(total-100)>0.05 || Object.keys(comp).some(function(k){return !species[k] && comp[k];})) return null;
    var mw=m.reduce(function(a,b){return a+b;},0)/total;
    return {fraction:m.map(function(v){return v/total/mw;}),density:mw/22.414};
  }
  function dot(x,y){return x.reduce(function(s,v,i){return s+v*y[i];},0);}
  function solve(streams){
    var x=[],sd=[],cols=[],issues=[],raw=[],totals=[],basis=[],target=[],fit=[],cost=0,largest=0;
    var required=["feed","steam","product","water","psa1","psa2","ng","nap","radiant","recovered","stack","loss"];
    var used={};
    streams.forEach(function(s){
      if(used[s.id] || required.indexOf(s.id)<0 && !/^extra[0-9]+$/.test(s.id)){issues.push("Invalid stream");return;}
      used[s.id]=1;
      if(!num(s.rate) || s.rate<0 || !num(s.sd) || s.sd<0 || (s.rate>0 && !s.sd) || (!s.rate && s.sd)){
        issues.push(s.id+" · measured flow and uncertainty");return;
      }
      var dir={feed:1,steam:1,product:-1,water:-1,psa1:-1}[s.id] || 0;
      if(s.id==="psa2" || /^extra/.test(s.id)){
        if([1,-1,0].indexOf(s.dir)<0 || (s.id==="psa2" && s.dir===1) || (s.id!=="psa2" && !s.dir)){
          issues.push(s.id+" · confirm boundary");return;
        }
        dir=s.dir;
      }
      var fuel=["ng","nap","psa1","psa2"].indexOf(s.id)>=0;
      var duty=["radiant","recovered","stack","loss"].indexOf(s.id)>=0;
      var col=[0,0,0,0,0,0];
      if(dir && s.rate){
        var a=s.fraction;
        if(s.id==="steam" || s.id==="water") a=[0,2.016/18.015,15.999/18.015,0];
        if(!Array.isArray(a) || a.length!==4 || !a.every(function(v){return num(v) && v>=0 && v<=1;})){
          issues.push(s.id+" · elemental assay");return;
        }
        var sum=a.reduce(function(u,v){return u+v;},0);
        if(sum>1.000001 || sum<=0){issues.push(s.id+" · invalid assay total");return;}
        a.forEach(function(v,i){col[i]=v*dir;});
        col[4]=dir*Math.max(0,1-sum);
      }
      if(fuel && s.rate){
        if(!num(s.ncv) || s.ncv<=0){issues.push(s.id+" · NCV");return;}
        col[5]=s.ncv/1000000;
      }
      if(duty) col[5]=-1;
      cols.push(col);x.push(s.rate);sd.push(s.sd);
    });
    required.forEach(function(id){if(!used[id]) issues.push(id+" · missing");});
    streams.forEach(function(s){
      if(["feed","product","steam","radiant"].indexOf(s.id)>=0 && !(s.rate>0)) issues.push(s.id+" · positive measurement required");
    });
    if(issues.length) return {ok:false,issues:issues};
    // Orthogonalise the rows of A times diag(sigma). Dependent constraints
    // must be consistent. Never invert a singular normal matrix.
    names.forEach(function(k,j){
      var row=cols.map(function(c){return c[j];}), r=dot(row,x);
      var input=row.reduce(function(a,v,i){return a+Math.max(0,v*x[i]);},0);
      totals.push(input);raw.push(r);
      var z=row.map(function(v,i){return v*sd[i];}),norm=Math.sqrt(dot(z,z));
      if(!norm){if(Math.abs(r)>1e-8 || j===5) issues.push(k+" · no independent signal");return;}
      basis.forEach(function(b,i){
        var u=dot(z,b);r-=u*target[i];
        z=z.map(function(v,t){return v-u*b[t];});
      });
      var n=Math.sqrt(dot(z,z));
      if(n<=norm*1e-9){if(Math.abs(r)>1e-7) issues.push(k+" · inconsistent");return;}
      basis.push(z.map(function(v){return v/n;}));target.push(r/n);
    });
    x.forEach(function(v,i){
      var z=-basis.reduce(function(n,b,j){return n+target[j]*b[i];},0);
      cost+=z*z;largest=Math.max(largest,Math.abs(z));
      var rate=v+sd[i]*z;
      if(!num(rate) || rate < -1e-8) issues.push(streams[i].id+" · negative fit");
      fit.push({id:streams[i].id,raw:v,rate:rate,z:z});
    });
    var residual=names.map(function(label,j){
      var after=fit.reduce(function(a,v,i){return a+v.rate*cols[i][j];},0);
      if(Math.abs(after)>1e-6 || !num(after)) issues.push(label+" · numerical failure");
      return {label:label,input:totals[j],output:totals[j]-raw[j],gap:raw[j],after:after};
    });
    var rank=basis.length,limit=[0,3.841,5.991,7.815,9.488,11.070,12.592][rank];
    if(cost>limit || largest>3) issues.push("Measurement disagreement · review instruments and boundary");
    return {ok:!issues.length,issues:issues,fit:fit,residual:residual,rank:rank,cost:cost,limit:limit,maxZ:largest};
  }
  H.balance={gas:gas,solve:solve,elements:elements};
})(typeof window!=="undefined"?window.HGU:require("./advisor-core.js").HGU);
