
# End-to-end test checklist

## 1. Market and language
- Switch among US / UK / DE / FR
- Confirm language selector updates correctly
- Confirm currency changes correctly
- Confirm footer links still work after switching

## 2. Product browsing
- Open homepage on desktop and mobile
- Open product detail page
- Check translated static labels
- Choose options and quantity
- Test Add to cart and Buy now

## 3. Checkout
- Fill first name / last name
- Fill phone and optional company
- Confirm country matches selected market
- Confirm region labels and select options match the market
- Complete an order in each market

## 4. After order
- Confirm success page shows:
  - order number
  - market
  - currency
  - address
  - support wording
- Go to admin and confirm the order record includes:
  - marketCode
  - languageCode
  - currency
  - company
  - address fields

## 5. Policy pages
Open and review:
- Contact Us
- Shipping Policy
- Refund Policy
- Privacy Policy
- Terms of Service
- FAQ

## 6. Mobile check
Use your phone on the same Wi-Fi and open the Network URL shown in terminal, for example:
http://192.168.x.x:4000
Do not use localhost on your phone.

## 7. What to log when you find a bug
Record:
- page URL
- market
- language
- desktop or mobile
- what you clicked
- what you expected
- what actually happened
