import { test,expect } from "@playwright/test";

test("photo suggestions use local models and require review before indexing",async({page})=>{
  test.setTimeout(150_000);
  const outside:string[]=[];
  page.on("request",r=>{if(/^https?:/.test(r.url()) && !r.url().startsWith("http://127.0.0.1:5173/")) outside.push(new URL(r.url()).hostname);});
  page.on("pageerror",err=>console.log(err.message.slice(0,120)));
  await page.route("**/sample-dog.jpg",route=>route.fulfill({path:"tests/fixtures/pet-dog.jpg",contentType:"image/jpeg"}));
  await page.addInitScript(()=>{
    const row=(id:number,file_path:string)=>({id,file_path,file_type:"image",title:id===1?"산책":"표지판",
      taken_at:"2026-12-12",created_at:"2026-12-12",width:900,height:400,size_bytes:1234,rating:0,comment:"",favorite:false});
    Object.defineProperty(window,"__TAURI_INTERNALS__",{value:{
      convertFileSrc:(path:string)=>path,invoke:async(command:string)=>{
        if(command==="list_media") return [row(1,"/sample-dog.jpg"),row(2,"/letters.png")];
        if(command==="pet_thumbnail") return "/sample-dog.jpg";
        if(command==="increment_media_view")return 1;
        if(command==="check_android_location_setup")return {locationEnabled:true,photoLocationGranted:true};
        return [];
      }
    }});
  });
  await page.goto("/");
  const textImage=await page.evaluate(async()=>{
    await document.fonts.ready;
    const canvas=document.createElement("canvas");
    canvas.width=900;canvas.height=400;
    const ctx=canvas.getContext("2d")!;
    ctx.fillStyle="white";ctx.fillRect(0,0,900,400);ctx.fillStyle="black";
    ctx.font="76px "+getComputedStyle(document.body).fontFamily;
    ctx.fillText("우리 가족 여행",90,200);
    return canvas.toDataURL().split(",")[1];
  });
  await page.route("**/letters.png",route=>route.fulfill({body:Buffer.from(textImage,"base64"),contentType:"image/png"}));
  await page.locator(".navList").getByRole("button",{name:"사진 기록",exact:true}).click();
  await page.locator('.mediaTile[data-media-id="1"]').click();
  const tool=page.locator(".photoSuggestions");
  await tool.locator("summary").click();
  const suggest=tool.getByText("설명과 태그 추천",{exact:true});
  await suggest.click();
  await tool.getByText("분석 취소",{exact:true}).click();
  await expect(tool).toContainText("분석을 취소했어요.");
  const start=Date.now();
  await suggest.click();
  await expect(tool.locator(".photoCandidate")).toContainText("강아지",{timeout:30000});
  console.log("Photo wall ms",Date.now()-start);
  await tool.getByText("메모에 넣기").click();
  const key="gamjassak:memory-book:v1";
  expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
  await tool.getByLabel("검색 태그").fill("산책 친구, 마루");
  await tool.getByText("사진 메모 저장").click();
  await expect(tool).toContainText("사진 메모를 저장했어요.");
  await page.screenshot({path:test.info().outputPath("photo.png"),scale:"css"});
  await page.keyboard.press("Escape");
  await page.locator('.mediaTile[data-media-id="2"]').click();
  await tool.locator("summary").click();
  const then=Date.now();
  await tool.getByText("글자 읽기",{exact:true}).click();
  await expect(tool.locator(".photoCandidate")).toContainText(/가족\s*여행/,{timeout:30000});
  console.log("OCR wall ms",Date.now()-then);
  await page.keyboard.press("Escape");
  await page.locator(".navList").getByRole("button",{name:"추억",exact:true}).click();
  await page.getByRole("textbox",{name:"사진과 추억 검색"}).fill("마루랑 산책했던 사진 찾아줘");
  await page.getByRole("button",{name:"사진 · 산책 열기"}).click();
  await tool.locator("summary").click();
  page.once("dialog",d=>void d.accept());
  await tool.getByText("메모 삭제",{exact:true}).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/일치하는 기록이 없어요/)).toBeVisible();
  expect(outside).toEqual([]);
});
