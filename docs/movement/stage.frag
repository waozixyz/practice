#version 330
uniform vec3 rightAxis, upAxis, eye, center;
uniform float height;
uniform bool proposed, yoga;
uniform vec3 contacts[6];
in vec2 xy;
out vec4 frag;
void main() {
    vec3 origin = center + height*.5*(xy.x*1.2*rightAxis+xy.y*upAxis);
    vec2 p = origin.xz - origin.y*eye.xz/eye.y;
    vec2 mat = abs(p+vec2(0,.09));
    vec3 color=mix(vec3(.80,.87,.86),vec3(.96,.95,.91),.5+.5*xy.y);
    if (proposed) {
        float wash=smoothstep(0.,1.,.55+.35*xy.y-.35*xy.x);
        color=mix(vec3(.43,.62,.62),vec3(1.,.91,.77),wash);
        float floorFade=1.-smoothstep(1.3,3.8,origin.y/eye.y);
        vec3 wood=mix(vec3(.57,.45,.37),vec3(.91,.80,.64),wash);
        float stripe=fract(p.x*4.8);
        wood+=.009*sin(p.x*73.+sin(p.y*2.4)+3.*sin(p.x*10.))-.025*(1.-smoothstep(0.,.023,stripe));
        color=mix(color,wood,.89*floorFade);
        color+=.025*sin(11.*(xy.x+.31*xy.y))*(1.-floorFade);
    }
    if(yoga && mat.x < .37 && mat.y < .995) {
        color=vec3(.733,.863,.816);
        if(mat.x>.36 || mat.y>.985 || abs(mat.y-.89)<.012) color=vec3(.49,.686,.667);
        if(abs(mat.y-.858)<.004) color=vec3(1.,.965,.855);
        if(proposed) {
            color=vec3(.17,.36,.365)+.015*sin(210.*p.x);
            if(abs(mat.y-.89)<.012 || abs(mat.x-.346)<.004)color=vec3(.89,.715,.425);
            if(abs(mat.y-.86)<.003)color=vec3(.95,.88,.71);
        }
    }
    if(proposed) {
        float shadow=0.;
        for (int i=0;i<6;i++) {
            vec2 dist=p-contacts[i].xz;
            float h=max(contacts[i].y-.05,0.);
            shadow+=exp(-dot(dist,dist)/(.009+h*.09))*.48*exp(-5.*h);
        }
        color*=1.-min(.54,shadow+.15*exp(-dot(p,p)*1.85));
    }
    frag=vec4(color,1.);
}
