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
        if (material >= 14) {
            bool linen = material < 18;
            vec3 dye = vec3(.025,.085,.115);
            if(material==14) dye=vec3(.88,.77,.58);
            if(material==16 || material==22) dye=vec3(.78,.39,.11);
            if(material==17) dye=vec3(.035,.205,.18);
            if(material==21) dye=vec3(.018,.35,.315);
            if(material==20 || material==19) dye=vec3(.055,.21,.225);
            vec2 p=vec2(rest.x+.43*rest.z,rest.y);
            float freq = linen ? 560. : 610.;
            vec2 weave = sin(freq*vec2(p.x+.56*p.y,p.y-.32*p.x) + 1.5*sin(24.*p.yx));
            float attenuation = 1.-smoothstep(2.,5.,freq*max(fwidth(p.x),fwidth(p.y)));
            float fold = sin(69.*p.y+9.*sin(8.*p.x)+4.*rest.z);
            float compression = exp(-abs(rest.y-.94)*17.) + exp(-abs(rest.y-.49)*29.);
            float textureLight = 1.+(.048*weave.x+.077*weave.y)*attenuation*(linen?1.:.55);
            textureLight += (linen?.22:.11)*compression*fold;
            if(material==18) textureLight += .38*smoothstep(.91,1.,abs(N.x));
            base=dye*textureLight;
            shine+=vec3(.07,.1,.1)*rim;
        } else if(material==12 || material==13) {
            shine+=vec3(.095,.058,.036)*pow(max(0.,N.y),4.);
        }
    }
    frag=vec4(pow(max(base*light+shine,vec3(0)),vec3(1./2.2)),1);
}
