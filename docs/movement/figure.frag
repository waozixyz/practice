#version 330
uniform sampler2D albedo;
uniform vec3 tint, eye;
uniform int material;
uniform bool proposed;
in vec3 n, rest;
in vec2 tex;
out vec4 frag;
void main() {
    vec4 ink = texture(albedo, tex);
    if (ink.a < 0.42) discard;
    vec3 base = pow(ink.rgb, vec3(2.2))*tint;
    vec3 N = normalize(n);
    vec3 light = vec3((1.4 + 1.2*max(0., dot(N,normalize(vec3(2,4,6)))))/3.141593);
    vec3 shine = vec3(0);
    if (proposed) {
        // Surface coordinates are in the bind pose, so fibres cannot slide as a joint bends.
        float rim = pow(1.-abs(clamp(dot(N,eye),-1.,1.)),3.0);
        float key = max(0.,dot(N,normalize(vec3(-.62,.82,.54))));
        float back = max(0.,dot(N,normalize(vec3(.65,.36,-.69))));
        light = vec3(.25,.32,.38) + vec3(.83,.73,.62)*key + vec3(.09,.15,.17)*max(0.,N.y);
        shine = vec3(1.,.72,.41)*(.38*back+.055)*rim;
        if (material == 23) {
            float border = smoothstep(.53, .73, length(tex));
            base = mix(vec3(.035,.40,.34), vec3(1.,.55,.14), border);
            vec3 halfDir = normalize(eye+normalize(vec3(-.28,.85,.36)));
            shine += vec3(1.,.9,.5)*pow(max(0.,dot(N,halfDir)),16.);
        } else if (material >= 14) {
            bool linen = material < 18;
            vec3 dye = vec3(.025,.085,.115);
            if(material==14) dye=vec3(.88,.77,.58);
            if(material==16 || material==22) dye=vec3(.78,.39,.11);
            if(material==17) dye=vec3(.035,.205,.18);
            if(material==21) dye=vec3(.018,.35,.315);
            if(material==20 || material==19) dye=vec3(.055,.21,.225);
            vec2 p=vec2(rest.x+.43*rest.z,rest.y);
            float freq = linen ? 560. : 880.;
            vec2 weave = sin(freq*vec2(p.x+.56*p.y,p.y-.32*p.x) + 1.5*sin(24.*p.yx));
            float attenuation = 1.-smoothstep(2.,5.,freq*max(fwidth(p.x),fwidth(p.y)));
            float fold = sin(69.*p.y+9.*sin(8.*p.x)+4.*rest.z);
            float compression = exp(-abs(rest.y-.94)*17.) + exp(-abs(rest.y-.49)*29.);
            float textureLight = 1.+(.048*weave.x+.077*weave.y)*attenuation*(linen?1.:.25);
            textureLight += (linen?.22:.11)*compression*fold;
            if(material==18) textureLight += .38*smoothstep(.91,1.,abs(N.x));
            base=dye*textureLight;
            shine+=vec3(.07,.1,.1)*rim;
        } else if(material==12 || material==13) {
            // Soft chestnut ribbons and a narrow secondary highlight.
            float strands = dot(base,vec3(.3,.5,.2));
            base = vec3(.021,.009,.014) + strands * vec3(2.55,1.03,.59);
            float band = dot(N,normalize(eye + vec3(-.47,.64,.28)));
            shine = vec3(.78,.35,.13)*(.34*back+.06)*rim;
            shine += vec3(.105,.051,.027)*pow(max(0.,band),11.);
            shine += vec3(.065,.025,.018)*pow(max(0.,N.y),5.);
        } else if (material == 7 || material == 9) {
            float wrap = clamp(.56+.44*dot(N,normalize(vec3(-.48,.63,.82))),0.,1.);
            light = mix(vec3(.54,.32,.30), vec3(1.03,.94,.86), wrap);
            shine = vec3(1.,.59,.34)*(.26*back+.05)*rim;
            if (material == 7 && rest.z < -.025) {
                vec2 cheek = (vec2(abs(rest.x),rest.y)-vec2(.047,1.451))/vec2(.024,.012);
                base *= mix(vec3(1.),vec3(1.025,.79,.75),exp(-dot(cheek,cheek)));
                vec2 lips = (rest.xy-vec2(0.,1.420))/vec2(.015,.005);
                base *= mix(vec3(1.),vec3(.92,.45,.48),exp(-dot(lips,lips)));
            }
        } else if (material == 5) {
            float glow = clamp(.86*base.r+1.35*base.g+.65*base.b,0.,1.);
            base = mix(vec3(.009,.007,.012),vec3(.066,.36,.268),smoothstep(.025,.79,glow));
            light = vec3(1.);
            shine = vec3(0.);
        } else if (material <= 6) {
            shine = vec3(0.);
            light = material == 6 ? vec3(1.25) : vec3(.95,.89,.87);
        }
    }
    frag=vec4(pow(max(base*light+shine,vec3(0)),vec3(1./2.2)),1);
}
