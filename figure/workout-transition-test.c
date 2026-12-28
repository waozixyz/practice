/* Standalone C99 regression. See workout-transition-check.py for invocation. */
#include "workout.h"
#include "movement.h"
#include "vrm.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int failures,cases,mode,ms,length,strip_work,current_phase;
static long samples;
static long unsupported[WORKOUT_MOVE_COUNT];
#ifndef WORKOUT_TEST_BASELINE
static long cached_samples,access_cached_samples;
static long preset_samples;
static long skip_samples;
#endif
static WorkoutBlock from,to;
static double max_joint,max_camera;
#ifndef WORKOUT_TEST_BASELINE
static double max_near_step,max_near_slide;
#endif
static int delta_joint;
static char worst_location[180];
static const char *names[32];
static long counts[32];
static int metrics;
static int allowed(int e,int v) {
  if(!v)return e!=11;
  if(v==3)return e==5;
  return (v==1||v==2)&&(e==4||e==8||e==9||e==10||e==11||e==12||e>=15);
}
static int access(int e) {
  return e==1||e==3?8000:e==2||e==7||e==10?7000:e==11?10000:e==6?6000:2000;
}
static void check(int ok,const char *name,double value,double limit) {
  if(ok)return;
  int metric=0;
  while(metric<metrics&&strcmp(names[metric],name))metric++;
  if(metric==metrics&&metrics<32)names[metrics++]=name;
  if(metric<32)counts[metric]++;
  failures++;
  if(metric<32&&counts[metric]<=8)fprintf(stderr,"FAIL %s custom=%d %d:%d -> %d:%d phase=%d length=%d t=%d value=%.7g limit=%.7g joint=%d\n",name,mode,from.exercise,from.variant,to.exercise,to.variant,current_phase,length,ms,value,limit,delta_joint);
}
static int points(const WorkoutScene *s,TaiChiVec3 *p) {
  const TaiChiSolved *b=&s->solved;int n=0;
  p[n++]=b->pelvis;p[n++]=b->spine1;p[n++]=b->chest;
  p[n++]=b->neck_base;p[n++]=b->head_center;p[n++]=b->head_top;
  for(int i=0;i<2;i++) {
    p[n++]=b->shoulders[i];p[n++]=b->elbows[i];p[n++]=b->wrists[i];p[n++]=b->palms[i];
    p[n++]=b->hips[i];p[n++]=b->knees[i];p[n++]=b->ankles[i];
    p[n++]=b->heels[i];p[n++]=b->balls[i];p[n++]=b->toes[i];
  }return n;
}
static WorkoutScene sample(WorkoutBlock next,WorkoutBlock prior,int phase,int t,int len) {
  WorkoutScene s={0};workout_scene(&s,next,prior,phase,t,len,30000+t,mode,0,1.43);return s;
}
static double delta(const WorkoutScene *a,const WorkoutScene *b) {
  TaiChiVec3 p[32],q[32];int n=points(a,p);points(b,q);double d=0;
  for(int i=0;i<n;i++) {
    double step=taichi_distance3(p[i],q[i]);
    if(step>d) {d=step;delta_joint=i;}
  }
  return d;
}
/* Test bend geometry independently of the IK pole implementation. */
static void anatomy(const WorkoutScene *s) {
  const TaiChiSolved *b=&s->solved;
  TaiChiVec3 forward=taichi_axis(b->pelvis_quat,0,0,1);
  for(int side=0;side<2;side++) {
    TaiChiVec3 axis=taichi_normalize3(taichi_sub3(b->ankles[side],b->hips[side]));
    TaiChiVec3 bend=taichi_sub3(b->knees[side],b->hips[side]);
    bend=taichi_add_scaled3(bend,axis,-taichi_dot3(bend,axis));
    delta_joint=side?21:11;
    double front=taichi_dot3(bend,forward);
    check(front>=-0.03,"knee bends backward",front,-0.03);
    TaiChiVec3 thigh=taichi_normalize3(taichi_sub3(b->knees[side],b->hips[side]));
    TaiChiVec3 shin=taichi_normalize3(taichi_sub3(b->ankles[side],b->knees[side]));
    double angle=taichi_dot3(thigh,shin);
    check(angle>=-0.94,"knee overfold",angle,-0.94);
    TaiChiVec3 upper=taichi_normalize3(taichi_sub3(b->elbows[side],b->shoulders[side]));
    TaiChiVec3 lower=taichi_normalize3(taichi_sub3(b->wrists[side],b->elbows[side]));
    delta_joint=side?17:7;
    angle=taichi_dot3(upper,lower);
    check(angle>=-0.94,"elbow overfold",angle,-0.94);
  }
}
/* A moving figure still needs a supporting surface. Include the anatomical
   offset from wrist/pelvis centres to the hand/seat, not just raw centres. */
static void support(const WorkoutScene *s) {
  const TaiChiSolved *b=&s->solved;int contacts=0;
  for(int side=0;side<2;side++) {
    contacts+=fmin(b->heels[side].y,fmin(b->balls[side].y,b->toes[side].y))<0.025;
    contacts+=b->wrists[side].y>=0&&b->wrists[side].y<0.065;
    contacts+=b->knees[side].y>=0&&b->knees[side].y<0.065;
  }
  contacts+=b->pelvis.y<0.16||b->chest.y<0.16;
  for(int box=0;box<s->box_count;box++) {
    const WorkoutBox *prop=&s->boxes[box];
    if(prop->high.y>0.43||prop->high.y<0.41||s->box_opacity<0.5)continue;
    int hands=0;
    for(int side=0;side<2;side++) {
      TaiChiVec3 w=b->wrists[side];
      hands+=fabs(w.y-(prop->high.y+0.035))<0.025&&w.x>=prop->low.x&&w.x<=prop->high.x&&w.z>=prop->low.z-0.025&&w.z<=prop->high.z+0.025;
      TaiChiVec3 feet[]={b->heels[side],b->balls[side],b->toes[side]};
      for(int point=0;point<3;point++) {
        TaiChiVec3 foot=feet[point];
        contacts+=fabs(foot.y-prop->high.y)<0.025&&foot.x>=prop->low.x&&
          foot.x<=prop->high.x&&foot.z>=prop->low.z&&foot.z<=prop->high.z;
      }
    }
    contacts+=hands;
    /* A low dip must be supported before the hips drop below the seat. */
    if(prop->high.z<0&&b->pelvis.y<=0.59)
      check(hands==2,"low bench hand support",hands,2);
  }
  check(contacts>0,"no physical support",contacts,1);
  if(!contacts&&to.exercise>=0&&to.exercise<WORKOUT_MOVE_COUNT)unsupported[to.exercise]++;
}
static int enters_box(TaiChiVec3 a,TaiChiVec3 b,WorkoutBox box) {
  double start[]={a.x,a.y,a.z},end[]={b.x,b.y,b.z};
  double low[]={box.low.x+0.003,box.low.y+0.003,box.low.z+0.003};
  double high[]={box.high.x-0.003,box.high.y-0.003,box.high.z-0.003};
  double first=0,last=1;
  for(int axis=0;axis<3;axis++) {
    if(low[axis]>=high[axis])return 0;
    double d=end[axis]-start[axis];
    if(fabs(d)<1e-12) {
      if(start[axis]<=low[axis]||start[axis]>=high[axis])return 0;
    } else {
      double p=(low[axis]-start[axis])/d,q=(high[axis]-start[axis])/d;
      first=fmax(first,fmin(p,q));last=fmin(last,fmax(p,q));
      if(last<=first)return 0;
    }
  }
  return last-first>1e-10;
}
static void valid(const WorkoutScene *s) {
  samples++;anatomy(s);TaiChiVec3 p[32];int n=points(s,p);
  for(int i=0;i<n;i++)check(isfinite(p[i].x)&&isfinite(p[i].y)&&isfinite(p[i].z),"finite joint",p[i].y,0);
  check(isfinite(s->framing.camera.yaw)&&isfinite(s->framing.view_height)&&s->framing.view_height>0,"camera finite",s->framing.view_height,0);
  check(s->box_count>=0&&s->box_count<=WORKOUT_BOX_CAPACITY&&s->box_opacity>=0&&s->box_opacity<=1,"props valid",s->box_opacity,1);
  const TaiChiSolved *b=&s->solved;
  for(int i=0;i<2;i++) {
    double floor=fmin(b->heels[i].y,fmin(b->balls[i].y,b->toes[i].y));
    check(floor>=-0.003,"foot penetration",floor,-0.003);
    check(fmin(b->wrists[i].y,b->palms[i].y)>=-0.003,"hand floor penetration",fmin(b->wrists[i].y,b->palms[i].y),-0.003);
    double actual[]={taichi_distance3(b->hips[i],b->knees[i]),taichi_distance3(b->knees[i],b->ankles[i]),taichi_distance3(b->shoulders[i],b->elbows[i]),taichi_distance3(b->elbows[i],b->wrists[i])};
    double expected[]={s->rig.thigh,s->rig.shin,s->rig.upper_arm,s->rig.fore_arm};
    for(int j=0;j<4;j++)check(fabs(actual[j]-expected[j])<0.003,"bone length",actual[j],expected[j]);
  }
  /* A centreline entering solid equipment is a definite collision, even
     without inflating it by the body's skin radius. A 3 mm inset avoids
     counting surface contact and numerical noise as penetration. Feet,
     hands, trunk and long limb segments are all included during access.
     Exact slab intersection also catches the thin bench top and legs;
     points themselves are included as segment endpoints. */
  static const int edges[][2]={{0,1},{1,2},{2,3},{3,4},{4,5},
    {3,6},{6,7},{7,8},{8,9},{0,10},{10,11},{11,12},{12,13},{13,14},{14,15},
    {3,16},{16,17},{17,18},{18,19},{0,20},{20,21},{21,22},{22,23},{23,24},{24,25}};
  if(s->box_opacity>=0.5)for(int box=0;box<s->box_count;box++) {
    WorkoutBox prop=s->boxes[box];
    for(unsigned edge=0;edge<sizeof edges/sizeof edges[0];edge++) {
      int first=edges[edge][0],last=edges[edge][1];
      int inside=enters_box(p[first],p[last],prop);
      delta_joint=last;
      check(!inside,"body prop penetration",box,0);
    }
  }
}
static void adjacent(const WorkoutScene *a,const WorkoutScene *b,double limit) {
  double d=delta(a,b);
  if(d>max_joint) {
    max_joint=d;
    snprintf(worst_location,sizeof worst_location,"custom=%d %d:%d -> %d:%d length=%d t=%d joint=%d",mode,from.exercise,from.variant,to.exercise,to.variant,length,ms,delta_joint);
  }
  check(d<=limit,"joint delta",d,limit);
  d=fabs(a->framing.camera.yaw-b->framing.camera.yaw);max_camera=fmax(max_camera,d);check(d<(limit<0.001?0.00001:0.045),"camera yaw",d,limit<0.001?0.00001:0.045);
  check(taichi_distance3(a->framing.camera.center,b->framing.camera.center)<0.02&&fabs(a->framing.view_height-b->framing.view_height)<0.025&&fabs(a->framing.view_center-b->framing.view_center)<0.025,"camera framing",fabs(a->framing.view_center-b->framing.view_center),0.025);
  int changed=a->box_count!=b->box_count;
  if(!changed)for(int i=0;i<a->box_count;i++)changed|=taichi_distance3(a->boxes[i].low,b->boxes[i].low)>0.00001||taichi_distance3(a->boxes[i].high,b->boxes[i].high)>0.00001;
  check(!changed||fmin(a->box_opacity,b->box_opacity)<0.006,"visible prop swap",fmin(a->box_opacity,b->box_opacity),0.006);
  d=fabs(a->box_opacity-b->box_opacity);check(d<0.07,"prop opacity",d,0.07);
}
/* The same retargeter used by the native scene, for both shipped avatars. */
static void avatars(const WorkoutScene *s) {
  for(int male=0;male<2;male++) {
    TaiChiVrmPose pose=taichi_vrm_pose(&s->solved,&s->rig,male);
    check(isfinite(pose.scale)&&pose.scale>0&&isfinite(pose.position.x)&&isfinite(pose.position.y)&&isfinite(pose.position.z),"avatar transform",pose.scale,0);
    for(int bone=0;bone<TAI_CHI_VRM_BONES;bone++) {
      TaiChiQuat q=pose.rotation[bone];
      double norm=q.x*q.x+q.y*q.y+q.z*q.z+q.w*q.w;
      check(isfinite(norm)&&fabs(norm-1)<0.00001,"avatar rotation",norm,1);
    }
  }
}
static void active_contacts(const WorkoutScene *s) {
  const TaiChiSolved *b=&s->solved;
  if(to.exercise==2||to.exercise==7||to.exercise==10||to.exercise==11) {
    double y=fmin(b->wrists[0].y,b->wrists[1].y);
    if(to.exercise==11&&!mode&&y>=0.065) {
      /* The side transfer may kneel or stand, but may never float. */
      support(s);
    } else check(y>=0&&y<0.065,"floor hand contact",y,0.065);
  }
  if(to.exercise==6) for(int side=0;side<2;side++) {
    double y=b->wrists[side].y;
    check(fabs(y-0.455)<0.003,"bench hand height",y,0.455);
    check(fabs(b->wrists[side].x)<0.3&&b->wrists[side].z>=-0.74&&b->wrists[side].z<=-0.24,"bench hand footprint",b->wrists[side].z,-0.24);
  }
  if(to.exercise==1) {
    double gap=b->pelvis.z+0.515;
    check(gap>0.10&&gap<0.15,"wall body contact",gap,0.125);
  }
}
static void transition(int len,int phase) {
  current_phase=phase;length=len;ms=0;cases++;WorkoutScene prev=sample(to,from,phase,0,len);valid(&prev);avatars(&prev);support(&prev);
  if(phase==WORKOUT_PHASE_REST) {
    WorkoutScene end=sample(from,from,WORKOUT_PHASE_WORK,from.seconds*1000,from.seconds*1000);
    adjacent(&end,&prev,0.00001);
  }
  for(int frame=1;;frame++) {
    ms=(frame*1000+30)/60;if(ms>len)ms=len;
    WorkoutScene s=sample(to,from,phase,ms,len);valid(&s);support(&s);avatars(&s);adjacent(&prev,&s,0.12);
        prev=s;if(ms==len)break;
  }
  WorkoutScene start=sample(to,from,WORKOUT_PHASE_WORK,0,to.seconds*1000);adjacent(&prev,&start,0.00001);
}
static void emit(int a,int b,int len) {
  int seconds=strip_work?len/1000:30;
  from=(WorkoutBlock){a,mode&&a==11?2:0,seconds};to=(WorkoutBlock){b,mode&&b==11?2:0,seconds};
  for(int f=0;f<=12;f++) {
    int t=strip_work?len/2+(f-6)*500:len*f/12;WorkoutScene s=sample(to,from,strip_work?WORKOUT_PHASE_WORK:WORKOUT_PHASE_REST,t,len);
    TaiChiVec3 p[32];int n=points(&s,p);
    printf("{\"ms\":%d,\"yaw\":%.9g,\"tilt\":%.9g,\"height\":%.9g,\"center\":%.9g,\"camera\":[%.9g,%.9g,%.9g],\"opacity\":%.9g,\"points\":[",t,s.framing.camera.yaw,s.framing.camera.tilt,s.framing.view_height,s.framing.view_center,s.framing.camera.center.x,s.framing.camera.center.y,s.framing.camera.center.z,s.box_opacity);
    for(int j=0;j<n;j++)printf("%s[%.9g,%.9g,%.9g]",j?",":"",p[j].x,p[j].y,p[j].z);
    printf("],\"boxes\":[");
    for(int j=0;j<s.box_count;j++) {
      WorkoutBox b=s.boxes[j];printf("%s[[%.9g,%.9g,%.9g],[%.9g,%.9g,%.9g],%u]",j?",":"",b.low.x,b.low.y,b.low.z,b.high.x,b.high.y,b.high.z,b.color);
    }puts("]}");
  }
}
#ifndef WORKOUT_TEST_BASELINE
typedef struct {
  TaiChiVec3 authored[2][3],anchor[2][3],actual[2][3],surface_anchor[2][3],near_anchor[2][3];
  int tracking[2][3],surface_tracking[2][3],plane[2][3],near_tracking[2][3],near_plane[2][3],initialized;
} ContactTrack;
/* Grounded points use a 20 um plane tolerance (including the shared toe
   floor-search error): 2 mm/frame and 5 mm total slide. A separate 1 mm
   near-surface band bounds lift/landing/soft-IK movement to 5 mm/frame and
   5 mm total. The minimum heel/ball/toe motion permits a real foot pivot.
   Stationary authored contacts independently check any solved IK drift. */
static void planted_contacts(ContactTrack *track,const WorkoutPlayback *player,
                             const WorkoutScene *scene) {
  for(int side=0;side<2;side++) {
    FootPose foot=player->shown.pose.feet[side];
    foot.x/=scene->rig.scale;foot.z/=scene->rig.scale;foot.lift/=scene->rig.scale;
    foot.yaw=(foot.yaw+player->shown.pose.yaw)*TAICHI_DEGREE;foot.pitch*=TAICHI_DEGREE;
    PlacedFoot placed=taichi_place_foot(foot,&scene->rig);
    TaiChiVec3 authored[]={placed.heel,placed.ball,placed.toe_tip};
    TaiChiVec3 actual[]={scene->solved.heels[side],scene->solved.balls[side],scene->solved.toes[side]};
    double min_step=1e9,min_slide=1e9,min_near_step=1e9,min_near_slide=1e9;
    int eligible=0,near_eligible=0;
    for(int point=0;point<3;point++) {
      TaiChiVec3 a=authored[point],b=actual[point];int surface=fabs(a.y)<0.001;
      int plane=fabs(b.y)<0.00002?1:0,near_plane=fabs(b.y)<0.001?1:0;
      for(int box=0;box<scene->box_count;box++) {
        WorkoutBox prop=scene->boxes[box];
        if(scene->box_opacity>=0.5&&prop.high.y>=0.41&&prop.high.y<=0.43&&
           fabs(b.y-prop.high.y)<0.00002&&b.x>=prop.low.x&&b.x<=prop.high.x&&
           b.z>=prop.low.z&&b.z<=prop.high.z)plane=2;
      }
      for(int box=0;box<scene->box_count;box++) {
        WorkoutBox prop=scene->boxes[box];
        if(scene->box_opacity>=0.5&&prop.high.y>=0.41&&prop.high.y<=0.43&&
           fabs(b.y-prop.high.y)<0.001&&b.x>=prop.low.x&&b.x<=prop.high.x&&
           b.z>=prop.low.z&&b.z<=prop.high.z)near_plane=2;
      }
      int near_continuous=track->initialized&&near_plane&&near_plane==track->near_plane[side][point];
      if(near_continuous) {
        TaiChiVec3 previous=track->actual[side][point];
        if(!track->near_tracking[side][point])track->near_anchor[side][point]=previous;
        TaiChiVec3 anchor=track->near_anchor[side][point];
        min_near_step=fmin(min_near_step,hypot(b.x-previous.x,b.z-previous.z));
        min_near_slide=fmin(min_near_slide,hypot(b.x-anchor.x,b.z-anchor.z));near_eligible++;
      }
      track->near_tracking[side][point]=near_continuous;track->near_plane[side][point]=near_plane;
      int continuous=track->initialized&&plane&&plane==track->plane[side][point];
      if(continuous) {
        TaiChiVec3 previous=track->actual[side][point];
        if(!track->surface_tracking[side][point])track->surface_anchor[side][point]=previous;
        TaiChiVec3 anchor=track->surface_anchor[side][point];
        min_step=fmin(min_step,hypot(b.x-previous.x,b.z-previous.z));
        min_slide=fmin(min_slide,hypot(b.x-anchor.x,b.z-anchor.z));eligible++;
      }
      track->surface_tracking[side][point]=continuous;track->plane[side][point]=plane;
      for(int box=0;box<scene->box_count;box++) {
        WorkoutBox prop=scene->boxes[box];
        if(scene->box_opacity>=0.5&&prop.high.y>=0.41&&prop.high.y<=0.43&&
           fabs(a.y-prop.high.y)<0.001&&a.x>=prop.low.x&&a.x<=prop.high.x&&
           a.z>=prop.low.z&&a.z<=prop.high.z)surface=1;
      }
      int fixed=track->initialized&&surface&&fabs(b.y-a.y)<0.001&&
        fabs(track->actual[side][point].y-a.y)<0.001&&
        taichi_distance3(a,track->authored[side][point])<1e-8;
      if(fixed) {
        if(!track->tracking[side][point])track->anchor[side][point]=track->actual[side][point];
        TaiChiVec3 anchor=track->anchor[side][point];
        double slide=hypot(b.x-anchor.x,b.z-anchor.z);
        check(slide<=0.005,"planted foot slide",slide,0.005);
      }
      track->tracking[side][point]=fixed;
      track->authored[side][point]=a;track->actual[side][point]=b;
    }
    // At least one continuously grounded point must stay put. Taking the
    // minimum across heel, ball and toe permits real rolling/pivot contact
    // while catching a whole authored foot being dragged along a surface.
    if(near_eligible) {
      if(min_near_step>max_near_step)max_near_step=min_near_step;
      if(min_near_slide>max_near_slide)max_near_slide=min_near_slide;
      check(min_near_step<=0.005,"near surface foot step",min_near_step,0.005);
      check(min_near_slide<=0.005,"near surface foot slide",min_near_slide,0.005);
    }
    if(eligible) {
      static int diagnostic=0;
      if((min_step>0.002||min_slide>0.005)&&diagnostic++<8) {
        fprintf(stderr,"surface diagnostic phase=%d t=%d side=%d step=%.9f slide=%.9f",current_phase,ms,side,min_step,min_slide);
        for(int point=0;point<3;point++)fprintf(stderr," point%d_y=%.9f authored_y=%.9f",point,actual[point].y,authored[point].y);
        fputc('\n',stderr);
      }
      check(min_step<=0.002,"surface foot step",min_step,0.002);
      check(min_slide<=0.005,"surface foot slide",min_slide,0.005);
    }
  }
  track->initialized=1;
}
static void preset_tests(void) {
  /* runners/workout_rules.ts presetTimeline: the short beginner circuit
     uses moves 12..17, not a shortened selection from the long circuit. */
  mode=0;
  for(int short_run=0;short_run<2;short_run++) {
    WorkoutPlayback player={0};ContactTrack contact={0};WorkoutScene prev={0};
    int count=short_run?6:12,ready=short_run?5000:10000,work=25000;
    int timeline=count*(ready+work),last=(short_run?12:0)+count-1;
    int finish=workout_finish_ms(last),phases=0,last_phase=-1,last_index=-1;
    long frames=0;cases++;
    for(int frame=0;;frame++) {
      int clock=(frame*1000+30)/60;if(clock>timeline+finish)clock=timeline+finish;
      int index=clock/(ready+work);if(index>=count)index=count-1;
      int local=clock-index*(ready+work);
      to=(WorkoutBlock){(short_run?12:0)+index,0,work/1000};
      from=(WorkoutBlock){index?to.exercise-1:-1,0,work/1000};
      int total=clock;
      if(clock>=timeline) {
        current_phase=WORKOUT_PHASE_FINISH;from=to;
        ms=clock-timeline;length=finish;total=timeline-1;
      } else if(local<ready) {
        current_phase=index?WORKOUT_PHASE_REST:WORKOUT_PHASE_PREPARE;
        ms=local;length=ready;
      } else {
        current_phase=WORKOUT_PHASE_WORK;ms=local-ready;length=work;
      }
      if(last_phase!=current_phase||last_index!=index) {
        phases++;last_phase=current_phase;last_index=index;
      }
      WorkoutScene s={0};
      workout_playback_scene(&player,&s,to,from,current_phase,ms,length,total,
                             mode,0,1.43,clock,false);
      valid(&s);avatars(&s);planted_contacts(&contact,&player,&s);frames++;preset_samples++;
      /* Jumping jacks intentionally leave the floor. Bound their flight
         by the authored 7 cm hop; every other phase needs a surface. */
      if(current_phase==WORKOUT_PHASE_WORK&&to.exercise==0) {
        for(int side=0;side<2;side++) {
          double floor=fmin(s.solved.heels[side].y,
              fmin(s.solved.balls[side].y,s.solved.toes[side].y));
          check(floor>=-0.003&&floor<=0.071,"planned jack flight",floor,0.071);
        }
      } else support(&s);
      if(current_phase==WORKOUT_PHASE_WORK)active_contacts(&s);
      check(!player.seeking,"preset continuous playback",player.seek_ms,0);
      if(frame)adjacent(&prev,&s,0.12);
      prev=s;if(clock==timeline+finish)break;
    }
    check(phases==2*count+1,"preset phase coverage",phases,2*count+1);
    WorkoutScene stood=sample(to,(WorkoutBlock){-1,0,30},WORKOUT_PHASE_PREPARE,0,ready);
    check(delta(&prev,&stood)<0.00001,"preset finishes standing",delta(&prev,&stood),0.00001);
    check(prev.box_opacity==0,"preset finishes hidden prop",prev.box_opacity,0);
    printf("preset=%s frames=%ld phases=%d timeline_ms=%d active_ms=%d finish_ms=%d\n",
           short_run?"short":"long",frames,phases,timeline,count*work,finish);
  }
}
static void cache_tests(void) {
  check(sizeof(WorkoutPlayback)<=5120,"playback storage bound",sizeof(WorkoutPlayback),5120);
  for(mode=0;mode<=1;mode++) {
    WorkoutPlayback player={0};
    for(int exercise=0;exercise<WORKOUT_MOVE_COUNT;exercise++)
      for(int variant=0;variant<(mode?4:1);variant++) {
        if(mode&&!allowed(exercise,variant))continue;
        for(int duration=0;duration<2;duration++) {
          from=to=(WorkoutBlock){exercise,variant,duration?17:exercise>=12?25:30};
          length=to.seconds*1000;current_phase=WORKOUT_PHASE_WORK;cases++;
          for(int frame=0;;frame++) {
            ms=(frame*1000+30)/60;if(ms>length)ms=length;
            WorkoutScene reference=sample(to,from,WORKOUT_PHASE_WORK,ms,length),cached={0};
            double clock=player.clock_ms+1000.0/60;
            workout_playback_scene(&player,&cached,to,from,WORKOUT_PHASE_WORK,ms,length,
                (int)clock,mode,0,1.43,clock,false);
            cached_samples++;
            /* These structures contain only doubles/vectors/quaternions:
               compare every solved value, including avatar orientations. */
            int same=!memcmp(&reference.solved,&cached.solved,sizeof cached.solved)&&
              !memcmp(&reference.rig,&cached.rig,sizeof cached.rig)&&
              !memcmp(&reference.framing,&cached.framing,sizeof cached.framing)&&
              reference.box_opacity==cached.box_opacity&&reference.box_count==cached.box_count;
            for(int box=0;box<reference.box_count&&box<cached.box_count;box++) {
              WorkoutBox a=reference.boxes[box],b=cached.boxes[box];
              same&=!memcmp(&a.low,&b.low,sizeof a.low)&&!memcmp(&a.high,&b.high,sizeof a.high)&&a.color==b.color;
            }
            check(same,"cached scene equality",delta(&reference,&cached),0);
            check(!player.seeking,"continuous cache playback",player.seek_ms,0);
            if(frame==0) {
              WorkoutActiveCache *active=&player.active;
              check(active->initialized&&active->block.exercise==exercise&&
                active->block.variant==variant&&active->block.seconds==to.seconds,
                "active cache invalidation",active->block.exercise,exercise);
              check(active->count>0&&active->count<=WORKOUT_ACTIVE_KEY_CAPACITY,
                "active cache key bound",active->count,WORKOUT_ACTIVE_KEY_CAPACITY);
              int period=0;
              for(int key=0;key<active->count&&key<WORKOUT_ACTIVE_KEY_CAPACITY;key++)
                period+=active->keys[key].hold_ms+active->keys[key].move_ms;
              check(period==active->period_ms,"active cache period",active->period_ms,period);
            }
            if(ms==length)break;
          }
        }
      }
  }
}

static void access_cache_tests(void) {
  WorkoutPlayback player={0};
  for(mode=0;mode<2;mode++)for(int e=0;e<WORKOUT_MOVE_COUNT;e++)
    for(int variant=0;variant<(mode?4:1);variant++) {
      if(mode&&!allowed(e,variant))continue;
      for(int duration=0;duration<2;duration++)for(int finishing=0;finishing<2;finishing++) {
        to=(WorkoutBlock){e,variant,duration?17:5};from=finishing?to:(WorkoutBlock){-1,0,5};
        current_phase=finishing?WORKOUT_PHASE_FINISH:WORKOUT_PHASE_PREPARE;
        length=workout_finish_ms(e)+(finishing?0:1800);cases++;
        for(int frame=0;;frame++) {
          ms=(frame*1000+30)/60;if(ms>length)ms=length;
          WorkoutScene reference=sample(to,from,current_phase,ms,length),cached={0};
          double clock=player.clock_ms+1000.0/60;
          workout_playback_scene(&player,&cached,to,from,current_phase,ms,length,
            (int)clock,mode,0,1.43,clock,false);access_cached_samples++;
          int same=!memcmp(&reference.solved,&cached.solved,sizeof cached.solved)&&
            !memcmp(&reference.framing,&cached.framing,sizeof cached.framing)&&
            reference.box_opacity==cached.box_opacity&&reference.box_count==cached.box_count;
          for(int box=0;box<reference.box_count&&box<cached.box_count;box++) {
            WorkoutBox a=reference.boxes[box],b=cached.boxes[box];
            same&=!memcmp(&a.low,&b.low,sizeof a.low)&&!memcmp(&a.high,&b.high,sizeof a.high)&&a.color==b.color;
          }
          check(same,"cached access equality",delta(&reference,&cached),0);
          check(!player.seeking,"continuous access cache playback",player.seek_ms,0);
          if(ms==length)break;
        }
      }
    }
}
static void finish_tests(WorkoutBlock block) {
  from=to=block;length=workout_finish_ms(block.exercise);current_phase=WORKOUT_PHASE_FINISH;ms=0;cases++;
  WorkoutScene prev=sample(to,from,WORKOUT_PHASE_FINISH,0,length);
  WorkoutScene end=sample(to,from,WORKOUT_PHASE_WORK,block.seconds*1000,block.seconds*1000);
  adjacent(&end,&prev,0.00001);valid(&prev);support(&prev);avatars(&prev);
  for(int frame=1;;frame++) {
    ms=(frame*1000+30)/60;if(ms>length)ms=length;
    WorkoutScene s=sample(to,from,WORKOUT_PHASE_FINISH,ms,length);
    valid(&s);support(&s);avatars(&s);adjacent(&prev,&s,0.12);prev=s;if(ms==length)break;
  }
  avatars(&prev);
  WorkoutScene standing=sample(to,(WorkoutBlock){-1,0,30},WORKOUT_PHASE_PREPARE,0,3000);
  check(delta(&prev,&standing)<0.00001,"finish standing",delta(&prev,&standing),0.00001);
  check(prev.box_opacity==0,"finish prop hidden",prev.box_opacity,0);
}
static void playback_support(const WorkoutScene *s,const WorkoutPlayback *p,int *flight) {
  double floor[2];
  for(int side=0;side<2;side++)floor[side]=fmin(s->solved.heels[side].y,
    fmin(s->solved.balls[side].y,s->solved.toes[side].y));
  if(p->block.exercise==0&&floor[0]>=0.025&&floor[1]>=0.025) {
    *flight+=17;
    check(fmax(floor[0],floor[1])<=0.071,"skip jack flight height",fmax(floor[0],floor[1]),0.071);
    check(*flight<=700,"skip jack flight duration",*flight,700);
  } else {*flight=0;support(s);}
}

static void consecutive_custom_tests(void) {
  mode=1;
  for(int e=0;e<WORKOUT_MOVE_COUNT;e++)for(int v=0;v<4;v++)if(allowed(e,v)) {
    WorkoutPlayback player={0};ContactTrack contact={0};WorkoutScene prev={0};
    int flight=0,finish=workout_finish_ms(e),end=22000+finish;cases++;
    for(int frame=0;;frame++) {
      int clock=(frame*1000+30)/60;if(clock>end)clock=end;
      from=(WorkoutBlock){e,v,5};to=(WorkoutBlock){e,v,clock<5000?5:17};
      current_phase=clock<22000?WORKOUT_PHASE_WORK:WORKOUT_PHASE_FINISH;
      length=current_phase==WORKOUT_PHASE_WORK?to.seconds*1000:finish;
      ms=clock<5000?clock:clock<22000?clock-5000:clock-22000;
      if(current_phase==WORKOUT_PHASE_FINISH)from=to;
      WorkoutScene scene={0};
      workout_playback_scene(&player,&scene,to,from,current_phase,ms,length,
        clock<22000?clock:21999,mode,0,1.43,clock,false);
      valid(&scene);avatars(&scene);playback_support(&scene,&player,&flight);
      planted_contacts(&contact,&player,&scene);
      check(!player.seeking,"consecutive custom continuity",player.seek_ms,0);
      if(frame)adjacent(&prev,&scene,0.12);
      prev=scene;
      if(clock==end)break;
    }
    check(workout_playback_finished(&player),"consecutive custom finishes",player.seeking,0);
  }
}
static void moving_skip_tests(void) {
  for(mode=0;mode<2;mode++)for(int source_side=0;source_side<2;source_side++)
    for(int short_goal=0;short_goal<2;short_goal++) {
      WorkoutPlayback player={0};ContactTrack contact={0};WorkoutScene prev={0},scene={0};
      from=(WorkoutBlock){source_side?11:4,mode&&source_side?2:0,30};
      to=(WorkoutBlock){short_goal?17:source_side?4:11,mode&&!source_side&&!short_goal?2:0,short_goal?5:30};
      int flight=0,done=0,joined=-1,work=to.seconds*1000,finish=workout_finish_ms(to.exercise);
      cases++;current_phase=WORKOUT_PHASE_WORK;length=30000;ms=5000;
      workout_playback_scene(&player,&prev,from,from,current_phase,ms,length,5000,mode,0,1.43,0,false);
      planted_contacts(&contact,&player,&prev);
      for(int frame=1;frame<=5400;frame++) {
        int clock=(frame*1000+30)/60,paused=clock>=6000&&clock<6500;
        int elapsed=clock<6000?clock:clock<6500?6000:clock-500;
        current_phase=elapsed<work?WORKOUT_PHASE_WORK:WORKOUT_PHASE_FINISH;
        length=elapsed<work?work:finish;ms=elapsed<work?elapsed:elapsed-work;
        if(ms>length)ms=length;
        workout_playback_scene(&player,&scene,to,elapsed<work?from:to,current_phase,ms,length,
          240000+(elapsed<work?elapsed:work-1),mode,0,1.43,clock,paused);
        valid(&scene);avatars(&scene);playback_support(&scene,&player,&flight);
        planted_contacts(&contact,&player,&scene);adjacent(&prev,&scene,paused?0.00001:0.12);prev=scene;
        if(!player.seeking&&elapsed<work&&joined<0)joined=elapsed;
        if(elapsed>=work+finish&&workout_playback_finished(&player)){done=1;break;}
      }
      check(done,"moving skip finishes",player.seek_ms,90000);
      if(!short_goal)check(joined>=0,"moving skip joins active block",joined,work);
      printf("moving_skip custom=%d source=%d goal=%d work_ms=%d joined_ms=%d finish_seek_ms=%.0f\n",
        mode,from.exercise,to.exercise,work,joined,player.seek_ms);
    }
}

static void frozen_work_skip_tests(void) {
  static const int starts[]={5000,16000,20000,29000};
  for(mode=0;mode<2;mode++)for(int variant=mode?1:0;variant<(mode?3:1);variant++)
    for(int start=0;start<4;start++) {
      WorkoutPlayback player={0};ContactTrack contact={0};WorkoutScene prev={0},scene={0};
      from=(WorkoutBlock){11,variant,30};to=(WorkoutBlock){17,0,5};
      int flight=0,work_clock=0,joined=-1,done=0,last_clock=0;cases++;
      workout_playback_scene(&player,&prev,from,from,WORKOUT_PHASE_WORK,starts[start],30000,
        starts[start],mode,0,1.43,0,false);
      for(int frame=1;frame<=2400;frame++) {
        int clock=(frame*1000+30)/60,paused=clock>=2000&&clock<2500;
        if(frame>1&&!paused&&!player.seeking)work_clock+=clock-last_clock;
        last_clock=clock;
        current_phase=work_clock<5000?WORKOUT_PHASE_WORK:WORKOUT_PHASE_FINISH;
        length=work_clock<5000?5000:workout_finish_ms(to.exercise);
        ms=work_clock<5000?work_clock:work_clock-5000;if(ms>length)ms=length;
        workout_playback_scene(&player,&scene,to,work_clock<5000?from:to,current_phase,ms,length,
          240000+(work_clock<5000?work_clock:4999),mode,0,1.43,clock,paused);
        valid(&scene);avatars(&scene);playback_support(&scene,&player,&flight);
        planted_contacts(&contact,&player,&scene);adjacent(&prev,&scene,paused?0.00001:0.12);
        prev=scene;
        if(!player.seeking&&joined<0)joined=clock-(clock>=2500?500:0);
        if(work_clock>=5000+length&&workout_playback_finished(&player)){done=1;break;}
      }
      int bound=start==0?10000:13000;
      check(joined>=0&&joined<=bound,"short side skip delay",joined,bound);
      check(done&&work_clock>=5000,"short destination fully played",work_clock,5000);
      printf("frozen_work_skip custom=%d variant=%d source_ms=%d joined_ms=%d work_ms=%d\n",
        mode,variant,starts[start],joined,work_clock);
    }
}

static void late_side_arrival_tests(void) {
  static const int starts[]={5000,16000,20000,29000,6400};mode=0;
  for(int seconds=25;seconds<=30;seconds+=5) for(int trial=0;trial<5;trial++) {
    WorkoutPlayback player={0};ContactTrack contact={0};WorkoutScene prev={0},scene={0};
    int done=0,flight=0;from=(WorkoutBlock){5,0,30};to=(WorkoutBlock){11,0,seconds};cases++;
    workout_playback_scene(&player,&prev,from,from,WORKOUT_PHASE_WORK,5000,30000,5000,0,0,1.43,0,false);
    for(int frame=1;frame<=3600;frame++) {
      int clock=(frame*1000+30)/60;
      length=seconds*1000;
      int goal=starts[trial]*seconds/30+(trial==4?clock:0);if(goal>length)goal=length;
      current_phase=WORKOUT_PHASE_WORK;ms=clock;
      workout_playback_scene(&player,&scene,to,from,current_phase,goal,length,
        240000+goal,0,0,1.43,clock,false);
      valid(&scene);avatars(&scene);playback_support(&scene,&player,&flight);
      planted_contacts(&contact,&player,&scene);adjacent(&prev,&scene,0.12);prev=scene;
      if(!player.seeking){done=1;check(clock<=15000,"late side arrival delay",clock,15000);break;}
    }
    check(done,"late side arrival joins",player.seek_ms,60000);
    printf("late_side_arrival goal_ms=%d moving=%d seek_ms=%.0f\n",starts[trial]*seconds/30,trial==4,player.seek_ms);
  }
}
static void camera_rate_tests(void) {
  TaiChiFraming reference[6]={0};double opacity[6]={0};
  static const int rates[]={30,60,120};mode=0;
  for(int rate_index=0;rate_index<3;rate_index++) {
    int rate=rates[rate_index],captured=0;double start=-1,last_unchanged=0;
    WorkoutPlayback player={0};WorkoutScene scene={0};cases++;
    from=(WorkoutBlock){5,0,30};to=(WorkoutBlock){1,0,30};
    workout_playback_scene(&player,&scene,from,from,WORKOUT_PHASE_WORK,0,30000,0,0,0,1.43,0,false);
    double initial=scene.framing.camera.yaw;
    for(int frame=1;frame<rate*12&&captured<6;frame++) {
      double clock=frame*1000.0/rate;
      workout_playback_scene(&player,&scene,to,from,WORKOUT_PHASE_WORK,0,30000,240000,0,0,1.43,clock,false);
      valid(&scene);support(&scene);avatars(&scene);
      if(start<0) {
        if(fabs(scene.framing.camera.yaw-initial)<1e-13)last_unchanged=clock;
        else start=last_unchanged;
      }
      if(start<0)continue;
      double relative=clock-start;int index=(int)llround(relative/200)-1;
      if(index<0||index>=6||fabs(relative-(index+1)*200)>1e-6)continue;
      if(!rate_index){reference[index]=scene.framing;opacity[index]=scene.box_opacity;}
      else {
        TaiChiFraming a=reference[index],b=scene.framing;
        double error=fabs(a.camera.yaw-b.camera.yaw)+fabs(a.camera.tilt-b.camera.tilt)+
          fabs(a.view_height-b.view_height)+fabs(a.view_center-b.view_center)+
          taichi_distance3(a.camera.center,b.camera.center)+fabs(opacity[index]-scene.box_opacity);
        check(error<1e-9,"camera frame rate invariance",error,1e-9);
      }
      captured++;
    }
    check(captured==6,"camera rate sample coverage",captured,6);
    printf("camera_rate hz=%d matched_samples=%d\n",rate,captured);
  }
}
static void skip_pair(WorkoutBlock source,WorkoutBlock goal,int reverse) {
  WorkoutPlayback player={0};ContactTrack contact={0};WorkoutScene prev={0},s={0};
  from=source;to=goal;cases++;
  int source_ms=source.exercise==4?source.seconds*500+1250:5000;
  int source_total=(reverse?240000:0)+source_ms;
  int target_base=reverse?0:240000,rest=reverse?10000:0;
  int hold=goal.exercise==4?1250:5000,flight=0,done=0;
  workout_playback_scene(&player,&prev,source,source,WORKOUT_PHASE_WORK,
    source_ms,source.seconds*1000,source_total,mode,0,1.43,0,false);
  valid(&prev);avatars(&prev);playback_support(&prev,&player,&flight);planted_contacts(&contact,&player,&prev);
  for(int frame=1;frame<=3600;frame++) {
    int clock=(frame*1000+30)/60,paused=frame<=30;
    int elapsed=paused?0:clock-500;
    int target_time=elapsed<rest?elapsed:elapsed-rest;
    if(elapsed>=rest&&target_time>hold)target_time=hold;
    int phase=elapsed<rest?WORKOUT_PHASE_REST:WORKOUT_PHASE_WORK;
    int len=phase==WORKOUT_PHASE_REST?rest:goal.seconds*1000;
    current_phase=phase;length=len;ms=elapsed;
    workout_playback_scene(&player,&s,goal,source,phase,target_time,len,
      target_base+(elapsed<rest?elapsed:rest+target_time),mode,0,1.43,clock,paused);
    valid(&s);playback_support(&s,&player,&flight);avatars(&s);skip_samples++;planted_contacts(&contact,&player,&s);
    adjacent(&prev,&s,paused?0.00001:0.12);prev=s;
    if(!player.seeking&&elapsed>=rest+hold) {done=1;break;}
  }
  check(done,"skip completes",player.seek_ms,60000);
  WorkoutScene target=sample(goal,source,WORKOUT_PHASE_WORK,hold,goal.seconds*1000);
  check(delta(&target,&prev)<0.00001,"skip target",delta(&target,&prev),0.00001);avatars(&prev);
}
static void repeated_skips(void) {
  for(mode=0;mode<2;mode++) {
    WorkoutPlayback player={0};ContactTrack contact={0};WorkoutScene prev={0},s={0};int flight=0,done=0;
    from=(WorkoutBlock){4,mode?1:0,30};to=(WorkoutBlock){11,mode?2:0,30};
    workout_playback_scene(&player,&prev,from,from,WORKOUT_PHASE_WORK,16250,30000,
      16250,mode,0,1.43,0,false);
    int goal_total=240000;cases++;
    for(int frame=1;frame<=5400;frame++) {
      int clock=(frame*1000+30)/60,paused=clock>=900&&clock<1500;
      if(frame==48||frame==96||frame==360||frame==720||frame==1200) {
        int exercise=frame==48?1:frame==96?7:frame==360?6:frame==720?4:2;
        to=(WorkoutBlock){exercise,0,30};goal_total=goal_total>120000?5000:240000;
      }
      current_phase=WORKOUT_PHASE_WORK;length=30000;ms=clock;
      workout_playback_scene(&player,&s,to,from,WORKOUT_PHASE_WORK,5000,30000,
        goal_total,mode,0,1.43,clock,paused);
      valid(&s);playback_support(&s,&player,&flight);avatars(&s);skip_samples++;planted_contacts(&contact,&player,&s);
      adjacent(&prev,&s,paused?0.00001:0.12);prev=s;
      if(clock>=20000&&!player.seeking) {done=1;break;}
    }
    check(done,"repeated skip completes",player.seek_ms,90000);
    WorkoutScene target=sample(to,from,WORKOUT_PHASE_WORK,5000,30000);
    check(delta(&target,&prev)<0.00001,"repeated skip target",delta(&target,&prev),0.00001);
  }
}
static void playback_tests(void) {
  for(mode=0;mode<2;mode++) {
    WorkoutBlock blocks[72];int count=0;
    for(int e=0;e<WORKOUT_MOVE_COUNT;e++)for(int v=0;v<(mode?4:1);v++)
      if(!mode||allowed(e,v))blocks[count++]=(WorkoutBlock){e,v,e>=12?25:30};
    for(int a=0;a<count;a++)for(int b=0;b<count;b++)for(int reverse=0;reverse<2;reverse++)
      skip_pair(blocks[a],blocks[b],reverse);
  }
  repeated_skips();
  consecutive_custom_tests();
  moving_skip_tests();
  frozen_work_skip_tests();
  camera_rate_tests();
  late_side_arrival_tests();
}
#endif
static void probe(void) {
  mode=0;from=(WorkoutBlock){1,0,30};to=(WorkoutBlock){7,0,30};length=10000;
  WorkoutScene prev=sample(to,from,WORKOUT_PHASE_REST,7890,length);
  for(ms=7891;ms<=7930;ms++) {
    WorkoutScene s=sample(to,from,WORKOUT_PHASE_REST,ms,length);
    double d=delta(&prev,&s);TaiChiVec3 p[32],q[32];points(&prev,p);points(&s,q);
    printf("probe t=%d joint=%d delta_m=%.9f from=[%.6f,%.6f,%.6f] to=[%.6f,%.6f,%.6f]\n",ms,delta_joint,d,p[delta_joint].x,p[delta_joint].y,p[delta_joint].z,q[delta_joint].x,q[delta_joint].y,q[delta_joint].z);
    prev=s;
  }
}
static int report(void) {
  printf("cases=%d samples=%ld failures=%d max_joint_step_m=%.6f max_camera_step_rad=%.6f\n",cases,samples,failures,max_joint,max_camera);
  printf("worst_joint_location=%s\n",worst_location);
#ifndef WORKOUT_TEST_BASELINE
  printf("max_near_surface_step_m=%.9f max_near_surface_slide_m=%.9f\n",max_near_step,max_near_slide);
#endif
  for(int i=0;i<metrics;i++)printf("metric=%s failures=%ld\n",names[i],counts[i]);
  for(int i=0;i<WORKOUT_MOVE_COUNT;i++)if(unsupported[i])printf("unsupported_exercise=%d frames=%ld\n",i,unsupported[i]);
  return failures?1:0;
}
#ifndef WORKOUT_TEST_BASELINE
/* Sample the same ten milliseconds of setup motion in normal playback and
   at the accelerated skip rate. Measure the solved figure at every change
   of support, including the change from free hands to planted hands. */
static void entry_tests(void) {
  for(int skip=0;skip<=1;skip++) {
    int joins=0,stops=0;
    const double dt=0.010; // seconds along the route, independent of playback rate
    double peak_accel=0,peak_wrist=0,min_speed=100;
    for(int e=0;e<WORKOUT_MOVE_COUNT;e++)for(int v=0;v<4;v++) {
      if(v&&!allowed(e,v))continue;
      mode=v!=0;from=(WorkoutBlock){-1,0,0};to=(WorkoutBlock){e,v,30};cases++;
      WorkoutPlayback player={0};WorkoutScene scene={0};
      length=workout_finish_ms(e);current_phase=WORKOUT_PHASE_PREPARE;
      workout_playback_scene(&player,&scene,to,from,current_phase,0,length,0,mode,0,1.43,0,false);
      int exchange=length-access(e),step=skip?5:10,join=0;
      TaiChiSolved a=scene.solved,b=a;
      for(ms=step;ms<=exchange+access(e)/(skip?2:1);ms+=step) {
        int index=player.access.index;
        if(skip)workout_playback_scene(&player,&scene,to,from,WORKOUT_PHASE_WORK,0,30000,
                                      240000,mode,0,1.43,ms,false);
        else workout_playback_scene(&player,&scene,to,from,current_phase,ms,length,
                                    ms,mode,0,1.43,ms,false);
        valid(&scene);support(&scene);
        TaiChiSolved c=scene.solved;
        if(join) {
          joins++;
          double speed=fmax(taichi_distance3(a.pelvis,c.pelvis),
                            taichi_distance3(a.neck_base,c.neck_base))/(2*dt);
          min_speed=fmin(min_speed,speed);
          if(speed<0.005)stops++;
          check(speed>=0.005,"entry torso stops",speed,0.005);
          double accel=2*taichi_distance3(b.neck_base,taichi_lerp3(a.neck_base,c.neck_base,0.5))/(dt*dt);
          check(accel<1,"entry torso acceleration",accel,1);
          peak_accel=fmax(peak_accel,accel);
          for(int side=0;side<2;side++) {
            double change=2*taichi_distance3(b.wrists[side],
              taichi_lerp3(a.wrists[side],c.wrists[side],0.5))/dt;
            peak_wrist=fmax(peak_wrist,change);
            check(change<0.04,"entry wrist velocity change",change,0.04);
          }
        }
        join=player.access.index!=index;a=b;b=c;
      }
    }
    check(joins==99,"entry support changes sampled",joins,99);
    printf("entry skip=%d joins=%d stops=%d min_speed=%.5f peak_accel=%.5f peak_wrist=%.5f\n",
           skip,joins,stops,min_speed,peak_accel,peak_wrist);
  }
}

static void flexion_test(void) {
  TaiChiRig rig=workout_rig();
  WorkoutPose pose=workout_standing();
  WorkoutTrunk trunk=workout_trunk_for(&pose,&rig);
  pose.hands[0].mode=WORKOUT_AT_WORLD;
  pose.hands[0].at=trunk.shoulders[0];
  TaiChiVec3 hip=taichi_add3(pose.pelvis,taichi_hip_offset(0,trunk.pelvis_quat,&rig));
  workout_foot(&pose,0,hip.x,hip.z,0,0,hip.y-rig.ankle_height);
  TaiChiSolved b=workout_solve(&pose,&rig);
  double arm=taichi_distance3(b.shoulders[0],b.wrists[0]);
  double leg=taichi_distance3(b.hips[0],b.ankles[0]);
  double min_arm=hypot(rig.upper_arm+rig.fore_arm*cos(155*TAICHI_DEGREE),rig.fore_arm*sin(155*TAICHI_DEGREE));
  double min_leg=hypot(rig.thigh+rig.shin*cos(155*TAICHI_DEGREE),rig.shin*sin(155*TAICHI_DEGREE));
  check(fabs(arm-min_arm)<1e-6,"elbow flexion limit",arm,min_arm);
  check(fabs(leg-min_leg)<1e-6,"knee flexion limit",leg,min_leg);
}
static void push_up_tests(void) {
  flexion_test();
  mode=1;
  WorkoutBlock blocks[]={{2,0,9},{10,0,9},{10,1,9},{10,2,9}};
  for(int n=0;n<4;n++) {
    from=to=blocks[n];
    WorkoutScene top=sample(to,from,WORKOUT_PHASE_WORK,0,9000);
    for(int phase=0;phase<=WORKOUT_PHASE_FINISH;phase++) {
      if(phase==WORKOUT_PHASE_REST)continue;
      current_phase=phase;length=phase==WORKOUT_PHASE_WORK?9000:10000;cases++;
      WorkoutBlock prior=phase==WORKOUT_PHASE_PREPARE?(WorkoutBlock){-1,0,0}:from;
      WorkoutScene prev=sample(to,prior,phase,0,length);
      int raised[2]={0};double low=1;
      for(ms=0;ms<=length;ms+=10) {
        WorkoutScene s=sample(to,prior,phase,ms,length);
        valid(&s);support(&s);avatars(&s);adjacent(&prev,&s,0.075);prev=s;
        const TaiChiSolved *b=&s.solved;
        int work=phase==WORKOUT_PHASE_WORK;
        int entry=phase==WORKOUT_PHASE_PREPARE?ms-3000:7000-ms;
        if(work)low=fmin(low,b->pelvis.y);
        int planted=0;
        for(int side=0;side<2;side++) {
          check(b->knees[side].y>0.045,"knee floor clearance",b->knees[side].y,0.045);
          check(b->elbows[side].y>0.04,"elbow floor clearance",b->elbows[side].y,0.04);
          double slip=taichi_distance3(b->wrists[side],top.solved.wrists[side]);
          planted+=slip<0.002;
          if(work&&b->wrists[side].y>b->shoulders[side].y+0.45)raised[side]=1;
          if(work||entry>=(side?3300:5200)) {
            double drift=taichi_distance3(b->balls[side],top.solved.balls[side]);
            check(drift<1e-5&&fabs(b->balls[side].y)<1e-5,"push-up toe anchor",drift,1e-5);
          }
          if(work||entry>=5200) {
            double leg=taichi_distance3(b->hips[side],b->ankles[side])/s.rig.leg_length;
            check(leg>0.998&&leg<0.99999,"push-up knee extension",leg,0.998);
          }
        }
        if(work||entry>=1800) {
          int required=work&&to.exercise==10?1:2;
          check(planted>=required,"push-up palm anchor",planted,required);
        }
        if(work||entry>=5200) {
          TaiChiVec3 ankles=taichi_lerp3(b->ankles[0],b->ankles[1],0.5);
          TaiChiVec3 line=taichi_normalize3(taichi_sub3(b->pelvis,ankles));
          double straight=taichi_dot3(line,taichi_normalize3(taichi_sub3(b->neck_base,b->pelvis)));
          check(straight>0.999,"push-up trunk alignment",straight,0.999);
        }
      }
      if(phase==WORKOUT_PHASE_WORK) {
        check(low<0.22,"push-up depth",low,0.22);
        if(to.exercise==10)for(int side=0;side<2;side++)
          check(raised[side]==(to.variant==0||to.variant==2-side),"rotation arm reach",raised[side],side);
      }
    }
  }
}

static void squat_tests(void) {
  // 22 seconds fits ten unscaled reps, including both 150 ms holds.
  mode=1;length=22000;current_phase=WORKOUT_PHASE_WORK;
  for(int shallow=0;shallow<=1;shallow++) {
    from=to=(WorkoutBlock){5,shallow?3:0,22};cases++;
    WorkoutScene start=sample(to,from,current_phase,0,length);
    for(ms=0;ms<=2200;ms+=5) {
      WorkoutScene s=sample(to,from,current_phase,ms,length);
      valid(&s);support(&s);
      const TaiChiSolved *b=&s.solved;
      double u=taichi_clamp(((ms<1100?ms:2350-ms)-150)/950.0,0,1);
      double depth=u*u*u*(10-15*u+6*u*u)*(shallow?0.46:1);
      double error=fabs(b->pelvis.y-(0.893-0.393*depth));
      check(error<1e-6,"squat timing",error,1e-6);
      if(ms==625||ms==1725) {
        double reach=b->neck_base.z-b->pelvis.z;
        double target=shallow?0.086:0.181;
        check(fabs(reach-target)<0.003,"squat hinge",reach,target);
      }
      for(int side=0;side<2;side++) {
        double slip=taichi_distance3(b->heels[side],start.solved.heels[side]);
        check(slip<1e-6,"squat heel",slip,1e-6);
        double tilt=fabs(b->wrists[side].y-b->shoulders[side].y);
        check(tilt<0.001,"squat level reach",tilt,0.001);
        if(!shallow&&(ms==625||ms==1725)) {
          double knee=taichi_distance3(b->knees[side],(TaiChiVec3){(side?-1:1)*0.15026,0.43092,0.18523});
          check(knee<0.002,"squat knee path",knee,0.002);
        }
      }
    }
  }
}
#endif
int main(int argc,char **argv) {
#ifndef WORKOUT_TEST_BASELINE
  if(argc==1||(argc==2&&!strcmp(argv[1],"--entries"))) {entry_tests();if(argc==2)return report();}
  if(argc==1||(argc==2&&!strcmp(argv[1],"--push-ups"))) {push_up_tests();if(argc==2)return report();}
  if(argc==1||(argc==2&&!strcmp(argv[1],"--squats"))) {squat_tests();if(argc==2)return report();}
  if(argc==2&&!strcmp(argv[1],"--moving")) {moving_skip_tests();consecutive_custom_tests();frozen_work_skip_tests();camera_rate_tests();late_side_arrival_tests();return report();}
  if(argc==2&&!strcmp(argv[1],"--presets")) {preset_tests();return report();}
  if(argc==2&&!strcmp(argv[1],"--skips")) {playback_tests();printf("skip_samples=%ld\n",skip_samples);return report();}
#endif
  if(argc==7&&!strcmp(argv[1],"--snapshot")) {
    mode=atoi(argv[2]);from=to=(WorkoutBlock){atoi(argv[3]),atoi(argv[4]),atoi(argv[5])};
    ms=atoi(argv[6]);WorkoutScene s=sample(to,from,WORKOUT_PHASE_WORK,ms,to.seconds*1000);
    TaiChiVec3 p[32];int n=points(&s,p);
    for(int i=0;i<n;i++)printf("point=%d x=%.9f y=%.9f z=%.9f\n",i,p[i].x,p[i].y,p[i].z);
    for(int i=0;i<s.box_count;i++)printf("box=%d low=[%.6f,%.6f,%.6f] high=[%.6f,%.6f,%.6f]\n",i,s.boxes[i].low.x,s.boxes[i].low.y,s.boxes[i].low.z,s.boxes[i].high.x,s.boxes[i].high.y,s.boxes[i].high.z);
    return 0;
  }
  if(argc==2&&!strcmp(argv[1],"--side-switch")) {strip_work=1;mode=0;emit(11,11,25000);return 0;}
  if(argc==2&&!strcmp(argv[1],"--probe")) {probe();return 0;}
  if(argc==6&&!strcmp(argv[1],"--strip")) {mode=atoi(argv[2]);emit(atoi(argv[3]),atoi(argv[4]),atoi(argv[5]));return 0;}
  for(mode=0;mode<=1;mode++) {
    WorkoutBlock blocks[72];int n=0;
    for(int e=0;e<WORKOUT_MOVE_COUNT;e++)for(int v=0;v<(mode?4:1);v++)
      if(!mode||allowed(e,v))blocks[n++]=(WorkoutBlock){e,v,e>=12?25:30};
    for(int a=0;a<n;a++) {
      from=to=blocks[a];length=to.seconds*1000;current_phase=WORKOUT_PHASE_WORK;
      WorkoutScene prev=sample(to,from,WORKOUT_PHASE_WORK,0,length);
      for(int f=1;f<=length*60/1000;f++) {
        ms=(f*1000+30)/60;WorkoutScene s=sample(to,from,WORKOUT_PHASE_WORK,ms,length);
        valid(&s);adjacent(&prev,&s,0.12);
        active_contacts(&s);avatars(&s);
        if(to.exercise!=0) support(&s);
        else for(int side=0;side<2;side++) {
          double floor=fmin(s.solved.heels[side].y,fmin(s.solved.balls[side].y,s.solved.toes[side].y));
          check(floor<=0.071,"active jack flight height",floor,0.071);
        }
        if(to.exercise==1||to.exercise==7) {
          for(int side=0;side<2;side++) {
            double d=taichi_distance3(prev.solved.balls[side],s.solved.balls[side]);
            check(d<0.00001,"hold foot contact",d,0.00001);
            if(to.exercise==7) {
              d=taichi_distance3(prev.solved.wrists[side],s.solved.wrists[side]);
              check(d<0.00001,"plank hand contact",d,0.00001);
            }
          }
        }
        prev=s;
      }
      if(mode) {
        WorkoutBlock odd=to;odd.seconds=17;
        WorkoutScene start=sample(odd,from,WORKOUT_PHASE_WORK,0,17000);
        WorkoutScene end=sample(odd,from,WORKOUT_PHASE_WORK,17000,17000);
        check(delta(&start,&end)<0.00001,"odd duration anchor",delta(&start,&end),0.00001);
      }
#ifndef WORKOUT_TEST_BASELINE
      finish_tests(blocks[a]);
#endif
      to=blocks[a];from.exercise=-1;transition(access(to.exercise)+3000,WORKOUT_PHASE_PREPARE);
      for(int b=0;b<n;b++) {
        from=blocks[a];to=blocks[b];
        transition(mode?access(from.exercise)+1000+access(to.exercise):10000,WORKOUT_PHASE_REST);
        transition(30000,WORKOUT_PHASE_REST);
      }
    }
  }
#ifndef WORKOUT_TEST_BASELINE
  playback_tests();
  cache_tests();
  access_cache_tests();
  preset_tests();
  printf("cached_samples=%ld access_cached_samples=%ld playback_bytes=%zu active_cache_bytes=%zu access_cache_bytes=%zu\n",cached_samples,access_cached_samples,sizeof(WorkoutPlayback),sizeof(WorkoutActiveCache),sizeof(WorkoutAccessCache));
  printf("preset_samples=%ld both_avatars_per_frame=1\n",preset_samples);
  printf("skip_samples=%ld\n",skip_samples);
#endif
  return report();
}
